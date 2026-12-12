(ns pad.main
  (:require [pad.server :as server])
  (:gen-class))

(defn -main
  "Environment: PORT (default 8081), HOST (address to listen on, default
  0.0.0.0) and STATIC_DIR (default: the frontend packaged in the jar)."
  [& _]
  (let [{:keys [port]} (server/start {:port (parse-long (or (System/getenv "PORT") "8081"))
                                      :host (or (System/getenv "HOST") "0.0.0.0")
                                      :static-dir (System/getenv "STATIC_DIR")})]
    (println "pad listening on port" port)
    @(promise)))
