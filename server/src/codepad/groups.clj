(ns codepad.groups
  "Codegroups as pure state transitions.

  Every transition takes the server state and returns
  {:state new-state, :out [[channel message] ...]}. The server stores the
  state and sends the messages in order. Channels are opaque values here.

  The shared document is a Yjs CRDT, so the server never interprets edits.
  It numbers each update (seq), relays it, and keeps a log of updates so
  that coders who join later can rebuild the document. When the log grows
  past compact-threshold, the sender of the latest update is asked for a
  snapshot that replaces every logged update up to the seq it has seen."
  (:require [codepad.protocol :as protocol]))

(def max-members 16)
(def compact-threshold 200)

(def empty-state {:groups {} :channels {}})

(defn- result
  ([state] {:state state :out []})
  ([state out] {:state state :out (vec out)}))

(defn- members [state group]
  (get-in state [:groups group :members] []))

(defn- other-channels [state group channel]
  (for [m (members state group) :when (not= channel (:channel m))]
    (:channel m)))

(defn- to-others [state group channel message]
  (for [ch (other-channels state group channel)] [ch message]))

(defn- join [state channel {:keys [name group clientId]}]
  (let [current (members state group)
        refuse #(result state [[channel {:type "join-error" :reason %}]])]
    (cond
      (get-in state [:channels channel]) (refuse "already-joined")
      (not (protocol/valid-name? name)) (refuse "invalid-name")
      (not (protocol/valid-name? group)) (refuse "invalid-group")
      (some #(= name (:name %)) current) (refuse "name-taken")
      (>= (count current) max-members) (refuse "group-full")
      :else
      (let [g (-> (get-in state [:groups group] {:members [] :log [] :seq 0})
                  (update :members conj {:name name :channel channel :client-id clientId}))
            state (-> state
                      (assoc-in [:groups group] g)
                      (assoc-in [:channels channel] {:name name :group group}))]
        (result state
                (cons [channel {:type "joined"
                                :name name
                                :group group
                                :members (mapv :name (:members g))
                                :log (mapv :update (:log g))
                                :seq (:seq g)}]
                      (to-others state group channel {:type "member-joined" :name name})))))))

(defn- append-update [state channel {:keys [name group]} data]
  (let [g (get-in state [:groups group])
        n (inc (:seq g))
        ask? (and (> (inc (count (:log g))) compact-threshold)
                  (>= (- n (:compact-requested-at g 0)) compact-threshold))
        g (cond-> (-> g
                      (assoc :seq n)
                      (update :log conj {:seq n :update data}))
            ask? (assoc :compact-requested-at n))
        state (assoc-in state [:groups group] g)]
    (result state
            (concat [[channel {:type "ack" :seq n}]]
                    (to-others state group channel {:type "update" :seq n :update data :from name})
                    (when ask? [[channel {:type "compact-request"}]])))))

(defn- compact [state channel {:keys [group]} {:keys [upTo snapshot]}]
  (let [g (get-in state [:groups group])]
    (if (> upTo (:seq g))
      (result state [[channel {:type "error" :reason "invalid-compact"}]])
      (result (assoc-in state [:groups group :log]
                        (into [{:seq upTo :update snapshot}]
                              (filter #(> (:seq %) upTo))
                              (:log g)))))))

(defn leave
  "The channel disconnected. Removes its member, and the group once empty."
  [state channel]
  (if-let [{:keys [name group]} (get-in state [:channels channel])]
    (let [member (first (filter #(= channel (:channel %)) (members state group)))
          remaining (filterv #(not= channel (:channel %)) (members state group))
          state (cond-> (update state :channels dissoc channel)
                  (empty? remaining) (update :groups dissoc group)
                  (seq remaining) (assoc-in [:groups group :members] remaining))]
      (result state
              (for [m remaining]
                [(:channel m) {:type "member-left" :name name :clientId (:client-id member)}])))
    (result state)))

(defn handle
  "Handles a message that codepad.protocol/parse accepted."
  [state channel {:keys [type] :as msg}]
  (let [member (get-in state [:channels channel])]
    (case type
      "ping" (result state [[channel {:type "pong"
                                       :groups (count (:groups state))
                                       :coders (count (:channels state))}]])
      "group-info" (result state [[channel {:type "group-info"
                                             :group (:group msg)
                                             :members (count (members state (:group msg)))}]])
      "join" (join state channel msg)
      (if (nil? member)
        (result state [[channel {:type "error" :reason "not-joined"}]])
        (let [{:keys [name group]} member]
          (case type
            "update" (append-update state channel member (:update msg))
            "compact" (compact state channel member msg)
            "awareness" (result state (to-others state group channel
                                                 {:type "awareness" :update (:update msg)}))
            "chat" (result state (to-others state group channel
                                            {:type "chat" :from name :text (:text msg)}))
            "typing" (result state (to-others state group channel
                                              {:type "typing" :from name :typing (:typing msg)}))))))))
