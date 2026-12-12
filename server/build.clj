(ns build
  (:require [clojure.tools.build.api :as b]))

(def class-dir "target/classes")
(def uber-file "target/pad.jar")
(def web-dist "../web/dist")

(defn clean [_]
  (b/delete {:path "target"}))

(defn uber
  "Builds target/pad.jar, including the frontend from ../web/dist
  (run `npm run build` in web/ first)."
  [_]
  (clean nil)
  (let [basis (b/create-basis {:project "deps.edn"})]
    (b/copy-dir {:src-dirs ["src" "resources"] :target-dir class-dir})
    (if (.isDirectory (java.io.File. web-dist))
      (b/copy-dir {:src-dirs [web-dist] :target-dir (str class-dir "/public")})
      (println "warning:" web-dist "not found; the jar will not serve the frontend"))
    (b/compile-clj {:basis basis :ns-compile '[pad.main] :class-dir class-dir})
    (b/uber {:class-dir class-dir :uber-file uber-file :basis basis :main 'pad.main})
    (println "built" uber-file)))
