(ns codepad.protocol
  "Parses and validates messages from clients.

  Messages are JSON objects with a \"type\". Yjs document and awareness
  updates are opaque to the server and travel as base64 strings."
  (:require [clojure.data.json :as json]
            [clojure.string :as str]))

(def max-name-length 24)
(def max-chat-length 2000)
(def max-update-length
  "Longest base64 update accepted, in characters (about 3 MiB of binary)."
  (* 4 1024 1024))

(defn valid-name?
  "True for a code-name or code-group: not blank and at most 24 characters."
  [s]
  (and (string? s)
       (not (str/blank? s))
       (<= (count s) max-name-length)))

(defn- base64? [s]
  (and (string? s)
       (<= (count s) max-update-length)
       (some? (re-matches #"[A-Za-z0-9+/]*={0,2}" s))))

(defn- chat-text? [s]
  (and (string? s)
       (not (str/blank? s))
       (<= (count s) max-chat-length)))

(def ^:private schemas
  "Message type -> {field predicate}. Fields not listed are dropped."
  {"join"       {:name string? :group string? :clientId nat-int?}
   "update"     {:update base64?}
   "awareness"  {:update base64?}
   "compact"    {:upTo nat-int? :snapshot base64?}
   "chat"       {:text chat-text?}
   "typing"     {:typing boolean?}
   "group-info" {:group string?}
   "ping"       {}})

(defn parse
  "Parses one text frame from a client.
  Returns {:message msg} with keyword keys, or {:error reason}."
  [text]
  (let [msg (when (string? text)
              (try (json/read-str text :key-fn keyword)
                   (catch Exception _ ::malformed)))
        schema (when (map? msg) (schemas (:type msg)))]
    (cond
      (not (string? text)) {:error "expected-text"}
      (= ::malformed msg) {:error "malformed-json"}
      (not (map? msg)) {:error "expected-object"}
      (nil? schema) {:error "unknown-type"}
      (not-every? (fn [[k valid?]] (valid? (get msg k))) schema) {:error "invalid-message"}
      :else {:message (select-keys msg (cons :type (keys schema)))})))
