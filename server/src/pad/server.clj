(ns pad.server
  "HTTP and WebSocket server: /web-socket for coders, /health, and static files."
  (:require [clojure.data.json :as json]
            [pad.groups :as groups]
            [pad.protocol :as protocol]
            [pad.static :as static]
            [org.httpkit.server :as http]))

(defn- log [& args]
  (println (str (java.time.Instant/now)) (apply str args)))

(defn- transition!
  "Applies a pad.groups transition and sends its messages. Holding the
  lock while sending keeps every coder's messages in seq order."
  [{:keys [state lock]} f & args]
  (locking lock
    (let [{new-state :state out :out} (apply f @state args)]
      (reset! state new-state)
      (doseq [[channel message] out]
        (http/send! channel (json/write-str message))))))

(defn- on-receive [server channel text]
  (try
    (let [{:keys [message error]} (protocol/parse text)]
      (if error
        (http/send! channel (json/write-str {:type "error" :reason error}))
        (do (when (= "join" (:type message))
              (log "join " (pr-str (:group message)) " as " (pr-str (:name message))))
            (transition! server groups/handle channel message))))
    (catch Exception e
      (log "error handling a message: " e)
      (http/send! channel (json/write-str {:type "error" :reason "server-error"})))))

(defn- handler [server]
  (fn [{:keys [uri] :as request}]
    (case uri
      "/web-socket"
      (if (:websocket? request)
        (http/as-channel request
                         {:on-receive #(on-receive server %1 %2)
                          :on-close (fn [channel _] (transition! server groups/leave channel))})
        {:status 426 :headers {"Content-Type" "text/plain"} :body "Expected a WebSocket upgrade"})

      "/health"
      {:status 200 :headers {"Content-Type" "text/plain"} :body "ok"}

      (static/serve (:static-dir server) request))))

(defn start
  "Starts the server. Options: :port (0 picks a free one), :host (the
  address to listen on; every interface by default) and :static-dir (nil
  serves public/ from the classpath). Returns the server; its :port is the
  port actually bound."
  [{:keys [port host static-dir] :or {port 8081 host "0.0.0.0"}}]
  (let [server {:state (atom groups/empty-state)
                :lock (Object.)
                :static-dir static-dir}
        http-server (http/run-server (handler server)
                                     {:port port
                                      :ip host
                                      :max-ws (* 8 1024 1024)
                                      :legacy-return-value? false})]
    (assoc server :http http-server :port (http/server-port http-server))))

(defn stop [server]
  @(http/server-stop! (:http server) {:timeout 1000}))
