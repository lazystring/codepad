(ns codepad.main
  (:require [codepad.server :as server])
  (:gen-class))

(defn -main
  "Environment: PORT (default 8081) and STATIC_DIR (default: the frontend
  packaged in the jar)."
  [& _]
  (let [{:keys [port]} (server/start {:port (parse-long (or (System/getenv "PORT") "8081"))
                                      :static-dir (System/getenv "STATIC_DIR")})]
    (println "codepad listening on port" port)
    @(promise)))
