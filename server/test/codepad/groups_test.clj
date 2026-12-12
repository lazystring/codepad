(ns codepad.groups-test
  "Channels are plain keywords here: the transitions never look inside them."
  (:require [clojure.test :refer [deftest is testing]]
            [codepad.groups :as groups]))

(defn- send-msg
  "Applies one message from channel and returns {:state :out}."
  [state channel message]
  (groups/handle state channel message))

(defn- join-msg [name group client-id]
  {:type "join" :name name :group group :clientId client-id})

(defn- joined
  "State after each [channel name] joined group \"g\", in order."
  [& channel-names]
  (reduce (fn [state [i [channel name]]]
            (:state (send-msg state channel (join-msg name "g" (inc i)))))
          groups/empty-state
          (map-indexed vector channel-names)))

;; Joining

(deftest the-first-coder-to-join-creates-the-group-and-gets-an-empty-log
  (let [{:keys [state out]} (send-msg groups/empty-state :ann (join-msg "ann" "g" 1))]
    (is (= [[:ann {:type "joined" :name "ann" :group "g" :members ["ann"] :log [] :seq 0}]] out))
    (is (= {:name "ann" :group "g"} (get-in state [:channels :ann])))))

(deftest a-coder-joining-an-existing-group-gets-its-members-and-log-and-the-others-are-told
  (let [state (-> (joined [:ann "ann"])
                  (send-msg :ann {:type "update" :update "AAE="}) :state)
        {:keys [out]} (send-msg state :bob (join-msg "bob" "g" 2))]
    (is (= [[:bob {:type "joined" :name "bob" :group "g" :members ["ann" "bob"] :log ["AAE="] :seq 1}]
            [:ann {:type "member-joined" :name "bob"}]]
           out))))

(deftest a-join-is-refused-with-a-reason-and-changes-nothing
  (let [state (joined [:ann "ann"])]
    (testing "the name is taken in that group"
      (is (= {:state state :out [[:bob {:type "join-error" :reason "name-taken"}]]}
             (send-msg state :bob (join-msg "ann" "g" 2)))))
    (testing "the name is blank or longer than 24 characters"
      (is (= [[:bob {:type "join-error" :reason "invalid-name"}]]
             (:out (send-msg state :bob (join-msg " " "g" 2)))))
      (is (= [[:bob {:type "join-error" :reason "invalid-name"}]]
             (:out (send-msg state :bob (join-msg (apply str (repeat 25 "b")) "g" 2))))))
    (testing "the group name is blank"
      (is (= [[:bob {:type "join-error" :reason "invalid-group"}]]
             (:out (send-msg state :bob (join-msg "bob" "" 2))))))
    (testing "the channel already joined a group"
      (is (= [[:ann {:type "join-error" :reason "already-joined"}]]
             (:out (send-msg state :ann (join-msg "ann2" "other" 1))))))))

(deftest the-same-name-may-be-used-in-different-groups
  (let [state (joined [:ann "ann"])]
    (is (= "joined" (-> (send-msg state :ann-2 (join-msg "ann" "other" 2)) :out first second :type)))))

(deftest the-seventeenth-coder-is-refused-because-the-group-is-full
  (let [state (apply joined (for [i (range 16)] [(keyword (str "c" i)) (str "coder" i)]))]
    (is (= 16 (count (get-in state [:groups "g" :members]))))
    (is (= [[:c16 {:type "join-error" :reason "group-full"}]]
           (:out (send-msg state :c16 (join-msg "coder16" "g" 17)))))))

;; Leaving

(deftest when-a-coder-disconnects-the-others-are-told-their-name-and-yjs-client-id
  (let [state (joined [:ann "ann"] [:bob "bob"])
        {state' :state out :out} (groups/leave state :bob)]
    (is (= [[:ann {:type "member-left" :name "bob" :clientId 2}]] out))
    (is (= ["ann"] (map :name (get-in state' [:groups "g" :members]))))
    (is (nil? (get-in state' [:channels :bob])))))

(deftest when-the-last-coder-disconnects-the-group-and-its-document-are-deleted
  (let [state (-> (joined [:ann "ann"]) (send-msg :ann {:type "update" :update "AAE="}) :state)]
    (is (= groups/empty-state (:state (groups/leave state :ann))))))

(deftest a-channel-that-never-joined-can-disconnect-without-effect
  (let [state (joined [:ann "ann"])]
    (is (= {:state state :out []} (groups/leave state :stranger)))))

;; Document updates

(deftest an-update-is-numbered-logged-acknowledged-to-the-sender-and-relayed-to-the-others
  (let [{:keys [state out]} (send-msg (joined [:ann "ann"] [:bob "bob"] [:cat "cat"])
                                      :ann {:type "update" :update "AAE="})]
    (is (= [[:ann {:type "ack" :seq 1}]
            [:bob {:type "update" :seq 1 :update "AAE=" :from "ann"}]
            [:cat {:type "update" :seq 1 :update "AAE=" :from "ann"}]]
           out))
    (is (= [{:seq 1 :update "AAE="}] (get-in state [:groups "g" :log])))))

(deftest updates-are-numbered-consecutively-per-group
  (let [state (-> (joined [:ann "ann"])
                  (send-msg :ann {:type "update" :update "AA=="}) :state
                  (send-msg :ann {:type "update" :update "AQ=="}) :state)]
    (is (= [[:ann {:type "ack" :seq 3}]]
           (:out (send-msg state :ann {:type "update" :update "Ag=="}))))))

(deftest group-messages-from-a-channel-that-has-not-joined-are-refused
  (doseq [message [{:type "update" :update "AAE="}
                   {:type "awareness" :update "AAE="}
                   {:type "compact" :upTo 0 :snapshot "AAE="}
                   {:type "chat" :text "hi"}
                   {:type "typing" :typing true}]]
    (is (= {:state groups/empty-state :out [[:stranger {:type "error" :reason "not-joined"}]]}
           (send-msg groups/empty-state :stranger message))
        (:type message))))

;; Compaction

(defn- with-updates
  "State with ann in group g after she sent n updates, \"u1\" .. \"un\"."
  [n]
  (reduce (fn [state i] (:state (send-msg state :ann {:type "update" :update (str "u" i)})))
          (joined [:ann "ann"])
          (range 1 (inc n))))

(deftest the-sender-is-asked-to-compact-once-the-log-exceeds-200-updates
  (let [state (with-updates 200)]
    (is (= [[:ann {:type "ack" :seq 201}] [:ann {:type "compact-request"}]]
           (:out (send-msg state :ann {:type "update" :update "u201"}))))))

(deftest a-compaction-request-is-not-repeated-for-the-next-200-updates
  (let [state (with-updates 201)]
    (is (= [[:ann {:type "ack" :seq 202}]]
           (:out (send-msg state :ann {:type "update" :update "u202"}))))
    (is (= [[:ann {:type "ack" :seq 401}] [:ann {:type "compact-request"}]]
           (:out (send-msg (with-updates 400) :ann {:type "update" :update "u401"}))))))

(deftest a-snapshot-replaces-the-logged-updates-it-covers-and-keeps-later-ones
  (let [state (:state (send-msg (with-updates 5) :ann {:type "compact" :upTo 3 :snapshot "s3"}))]
    (is (= [{:seq 3 :update "s3"} {:seq 4 :update "u4"} {:seq 5 :update "u5"}]
           (get-in state [:groups "g" :log])))
    (testing "a coder joining afterwards gets the snapshot first, and the current seq"
      (is (= {:log ["s3" "u4" "u5"] :seq 5}
             (-> (send-msg state :bob (join-msg "bob" "g" 2)) :out first second (select-keys [:log :seq])))))))

(deftest a-snapshot-claiming-updates-that-do-not-exist-yet-is-refused
  (let [state (with-updates 2)]
    (is (= {:state state :out [[:ann {:type "error" :reason "invalid-compact"}]]}
           (send-msg state :ann {:type "compact" :upTo 3 :snapshot "s3"})))))

;; Relayed messages

(deftest chat-typing-and-awareness-go-to-the-other-members-only-and-name-the-sender
  (let [state (joined [:ann "ann"] [:bob "bob"])
        other-group (:state (send-msg state :zed (join-msg "zed" "elsewhere" 9)))]
    (is (= [[:bob {:type "chat" :from "ann" :text "hello"}]]
           (:out (send-msg other-group :ann {:type "chat" :text "hello"}))))
    (is (= [[:bob {:type "typing" :from "ann" :typing true}]]
           (:out (send-msg other-group :ann {:type "typing" :typing true}))))
    (is (= [[:bob {:type "awareness" :update "AAE="}]]
           (:out (send-msg other-group :ann {:type "awareness" :update "AAE="}))))))

(deftest relayed-messages-do-not-change-the-state
  (let [state (joined [:ann "ann"] [:bob "bob"])]
    (is (= state (:state (send-msg state :ann {:type "chat" :text "hello"}))))))

;; Server information

(deftest ping-replies-with-the-number-of-groups-and-coders-online
  (let [state (:state (send-msg (joined [:ann "ann"] [:bob "bob"]) :zed (join-msg "zed" "other" 3)))]
    (is (= [[:anyone {:type "pong" :groups 2 :coders 3}]]
           (:out (send-msg state :anyone {:type "ping"}))))))

(deftest group-info-counts-members-and-is-zero-for-a-group-that-does-not-exist
  (let [state (joined [:ann "ann"] [:bob "bob"])]
    (is (= [[:anyone {:type "group-info" :group "g" :members 2}]]
           (:out (send-msg state :anyone {:type "group-info" :group "g"}))))
    (is (= [[:anyone {:type "group-info" :group "nope" :members 0}]]
           (:out (send-msg state :anyone {:type "group-info" :group "nope"}))))))
