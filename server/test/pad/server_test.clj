(ns pad.server-test
  "Runs the real server on a free port and talks to it over HTTP and WebSocket."
  (:require [clojure.data.json :as json]
            [clojure.java.io :as io]
            [clojure.test :refer [deftest is testing use-fixtures]]
            [pad.server :as server])
  (:import (java.net URI)
           (java.net.http HttpClient HttpRequest HttpResponse$BodyHandlers WebSocket$Listener)
           (java.nio.file Files)
           (java.nio.file.attribute FileAttribute)
           (java.util.concurrent LinkedBlockingQueue TimeUnit)))

(def ^:dynamic *port* nil)
(def ^:dynamic *static-dir* nil)

(use-fixtures :each
  (fn [run-test]
    (let [dir (.toFile (Files/createTempDirectory "pad-static" (make-array FileAttribute 0)))]
      (spit (io/file dir "index.html") "<h1>pad</h1>")
      (.mkdirs (io/file dir "assets"))
      (spit (io/file dir "assets" "app-1a2b.js") "console.log(1)")
      (let [s (server/start {:port 0 :static-dir (str dir)})]
        (try (binding [*port* (:port s) *static-dir* dir] (run-test))
             (finally (server/stop s)))))))

(def ^:private http (HttpClient/newHttpClient))

(defn- http-get [path]
  (let [response (.send http
                        (.build (HttpRequest/newBuilder (URI. (str "http://localhost:" *port* path))))
                        (HttpResponse$BodyHandlers/ofString))]
    {:status (.statusCode response)
     :content-type (.orElse (.firstValue (.headers response) "content-type") nil)
     :cache-control (.orElse (.firstValue (.headers response) "cache-control") nil)
     :body (.body response)}))

(defn- connect
  "Opens a WebSocket. Returns {:ws ws, :inbox queue-of-parsed-messages}."
  []
  (let [inbox (LinkedBlockingQueue.)
        text (StringBuilder.)
        listener (reify WebSocket$Listener
                   (onText [_ ws data last?]
                     (.append text data)
                     (when last?
                       (.put inbox (json/read-str (str text) :key-fn keyword))
                       (.setLength text 0))
                     (.request ws 1)
                     nil))
        ws (.join (.buildAsync (.newWebSocketBuilder http)
                               (URI. (str "ws://localhost:" *port* "/web-socket"))
                               listener))]
    {:ws ws :inbox inbox}))

(defn- send! [{:keys [ws]} message]
  (.join (.sendText ws (json/write-str message) true)))

(defn- receive
  "The next message, or ::timeout after 5 seconds."
  [{:keys [inbox]}]
  (or (.poll inbox 5 TimeUnit/SECONDS) ::timeout))

(defn- disconnect! [{:keys [ws]}]
  (.join (.sendClose ws 1000 "bye")))

(defn- join! [client name group client-id]
  (send! client {:type "join" :name name :group group :clientId client-id})
  (receive client))

;; WebSocket

(deftest two-coders-join-a-group-and-an-update-from-one-reaches-the-other
  (let [ann (connect) bob (connect)]
    (is (= {:type "joined" :name "ann" :group "g" :members ["ann"] :log [] :seq 0}
           (join! ann "ann" "g" 1)))
    (is (= ["ann" "bob"] (:members (join! bob "bob" "g" 2))))
    (is (= {:type "member-joined" :name "bob"} (receive ann)))
    (send! ann {:type "update" :update "AAE="})
    (is (= {:type "ack" :seq 1} (receive ann)))
    (is (= {:type "update" :seq 1 :update "AAE=" :from "ann"} (receive bob)))))

(deftest updates-from-two-coders-reach-everyone-in-the-same-seq-order
  (let [ann (connect) bob (connect) cat (connect)]
    (join! ann "ann" "g" 1) (join! bob "bob" "g" 2) (join! cat "cat" "g" 3)
    (dotimes [_ 3] (receive ann)) (receive bob) ; member-joined notices
    (run! deref [(future (dotimes [_ 10] (send! ann {:type "update" :update "AAE="})))
                 (future (dotimes [_ 10] (send! bob {:type "update" :update "AgM="})))])
    (let [seqs (fn [client] (->> (repeatedly 40 #(receive client))
                                 (keep #(when (#{"update" "ack"} (:type %)) (:seq %)))
                                 (take 20)))]
      (is (= (range 1 21) (sort (seqs ann))) "ann sees each seq once")
      (is (= (range 1 21) (repeatedly 20 #(:seq (receive cat)))) "cat, who sent nothing, gets 1..20 in order"))))

(deftest a-late-joiner-receives-the-logged-updates
  (let [ann (connect)]
    (join! ann "ann" "g" 1)
    (send! ann {:type "update" :update "AAE="})
    (send! ann {:type "update" :update "AgM="})
    (receive ann) (receive ann)
    (let [bob (connect)]
      (is (= {:log ["AAE=" "AgM="] :seq 2} (select-keys (join! bob "bob" "g" 2) [:log :seq]))))))

(deftest disconnecting-tells-the-others-and-the-last-one-out-deletes-the-group
  (let [ann (connect) bob (connect)]
    (join! ann "ann" "g" 1) (join! bob "bob" "g" 22) (receive ann)
    (send! bob {:type "update" :update "AAE="}) (receive bob) (receive ann)
    (disconnect! bob)
    (is (= {:type "member-left" :name "bob" :clientId 22} (receive ann)))
    (disconnect! ann)
    (let [probe (connect)]
      (Thread/sleep 200)
      (send! probe {:type "group-info" :group "g"})
      (is (= {:type "group-info" :group "g" :members 0} (receive probe)))
      (is (= {:log [] :seq 0} (select-keys (join! probe "cat" "g" 3) [:log :seq]))
          "a new group with the same name starts with an empty document"))))

(deftest bad-messages-get-an-error-and-the-connection-stays-usable
  (let [client (connect)]
    (send! client {:type "nonsense"})
    (is (= {:type "error" :reason "unknown-type"} (receive client)))
    (.join (.sendText (:ws client) "{oops" true))
    (is (= {:type "error" :reason "malformed-json"} (receive client)))
    (send! client {:type "chat" :text "hi"})
    (is (= {:type "error" :reason "not-joined"} (receive client)))
    (send! client {:type "ping"})
    (is (= {:type "pong" :groups 0 :coders 0} (receive client)))))

;; HTTP

(deftest with-host-127-0-0-1-the-server-answers-there-and-refuses-other-addresses
  (let [s (server/start {:port 0 :host "127.0.0.1"})
        connect-to (fn [address]
                     (try (with-open [_ (java.net.Socket. ^String address ^long (:port s))] :connected)
                          (catch java.net.ConnectException _ :refused)))]
    (try
      (is (= :connected (connect-to "127.0.0.1")))
      (is (= :refused (connect-to "127.0.0.2")) "reachable only when listening on every interface")
      (finally (server/stop s)))))

(deftest health-check-answers-ok
  (is (= {:status 200 :body "ok"} (select-keys (http-get "/health") [:status :body]))))

(deftest the-web-socket-path-without-an-upgrade-answers-426
  (is (= 426 (:status (http-get "/web-socket")))))

(deftest static-files-are-served-with-their-content-type
  (testing "/ serves index.html, revalidated on every load"
    (is (= {:status 200 :content-type "text/html; charset=utf-8" :cache-control "no-cache" :body "<h1>pad</h1>"}
           (select-keys (http-get "/") [:status :content-type :cache-control :body]))))
  (testing "hashed assets are cached for a year"
    (is (= {:status 200 :content-type "text/javascript; charset=utf-8"
            :cache-control "public, max-age=31536000, immutable"}
           (select-keys (http-get "/assets/app-1a2b.js") [:status :content-type :cache-control])))))

(deftest an-extensionless-path-serves-the-html-page-of-that-name
  (spit (io/file *static-dir* "notes.html") "<h1>notes</h1>")
  (is (= {:status 200 :body "<h1>notes</h1>"} (select-keys (http-get "/notes") [:status :body]))))

(deftest missing-files-and-paths-outside-the-static-directory-are-404
  (spit (io/file (.getParentFile *static-dir*) "secret.txt") "do not serve")
  (is (= 404 (:status (http-get "/missing.js"))))
  (is (= 404 (:status (http-get "/assets/"))) "a directory with no index.html")
  (is (= 404 (:status (http-get "/assets"))) "a directory, not assets.html")
  (is (= 404 (:status (http-get "/../secret.txt"))))
  (is (= 404 (:status (http-get "/assets/../../secret.txt"))))
  (is (= 404 (:status (http-get "/%2e%2e/secret.txt")))))
