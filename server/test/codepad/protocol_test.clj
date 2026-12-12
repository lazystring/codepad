(ns codepad.protocol-test
  (:require [clojure.test :refer [deftest is testing]]
            [codepad.protocol :as protocol]))

(deftest a-valid-join-message-parses-to-a-map-with-keyword-keys
  (is (= {:message {:type "join" :name "ann" :group "cs101" :clientId 7}}
         (protocol/parse "{\"type\":\"join\",\"name\":\"ann\",\"group\":\"cs101\",\"clientId\":7}"))))

(deftest fields-outside-the-schema-are-dropped
  (is (= {:message {:type "chat" :text "hi"}}
         (protocol/parse "{\"type\":\"chat\",\"text\":\"hi\",\"from\":\"someone-else\"}"))))

(deftest malformed-input-is-rejected-with-a-reason
  (testing "not JSON"
    (is (= {:error "malformed-json"} (protocol/parse "{not json"))))
  (testing "JSON but not an object"
    (is (= {:error "expected-object"} (protocol/parse "[1,2]"))))
  (testing "a binary frame"
    (is (= {:error "expected-text"} (protocol/parse (byte-array [1 2 3])))))
  (testing "an unknown type"
    (is (= {:error "unknown-type"} (protocol/parse "{\"type\":\"delete-everything\"}"))))
  (testing "no type"
    (is (= {:error "unknown-type"} (protocol/parse "{\"text\":\"hi\"}")))))

(deftest a-message-with-a-missing-or-mistyped-field-is-invalid
  (is (= {:error "invalid-message"} (protocol/parse "{\"type\":\"join\",\"name\":\"ann\",\"group\":\"g\"}"))
      "join without clientId")
  (is (= {:error "invalid-message"} (protocol/parse "{\"type\":\"typing\",\"typing\":\"yes\"}"))
      "typing must be a boolean")
  (is (= {:error "invalid-message"} (protocol/parse "{\"type\":\"compact\",\"upTo\":-1,\"snapshot\":\"\"}"))
      "upTo must not be negative"))

(deftest updates-must-be-base64-of-bounded-length
  (is (contains? (protocol/parse "{\"type\":\"update\",\"update\":\"AQID+/==\"}") :message))
  (is (= {:error "invalid-message"} (protocol/parse "{\"type\":\"update\",\"update\":\"not base64!\"}")))
  (let [too-long (apply str (repeat (inc protocol/max-update-length) "A"))]
    (is (= {:error "invalid-message"}
           (protocol/parse (str "{\"type\":\"update\",\"update\":\"" too-long "\"}"))))))

(deftest chat-text-must-be-non-blank-and-at-most-2000-characters
  (is (= {:error "invalid-message"} (protocol/parse "{\"type\":\"chat\",\"text\":\"   \"}")))
  (is (contains? (protocol/parse (str "{\"type\":\"chat\",\"text\":\"" (apply str (repeat 2000 "x")) "\"}")) :message))
  (is (= {:error "invalid-message"}
         (protocol/parse (str "{\"type\":\"chat\",\"text\":\"" (apply str (repeat 2001 "x")) "\"}")))))

(deftest names-are-valid-when-non-blank-and-at-most-24-characters
  (is (protocol/valid-name? "a"))
  (is (protocol/valid-name? (apply str (repeat 24 "n"))))
  (is (protocol/valid-name? "x' onmouseover='alert(1)") "markup is the client's job to escape")
  (is (not (protocol/valid-name? (apply str (repeat 25 "n")))))
  (is (not (protocol/valid-name? "")))
  (is (not (protocol/valid-name? " \t")))
  (is (not (protocol/valid-name? nil))))
