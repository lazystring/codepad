(ns codepad.static
  "Serves the built frontend, from a directory or from public/ on the classpath."
  (:require [clojure.java.io :as io]
            [clojure.string :as str]))

(def ^:private content-types
  {"html" "text/html; charset=utf-8"
   "js" "text/javascript; charset=utf-8"
   "css" "text/css; charset=utf-8"
   "json" "application/json"
   "map" "application/json"
   "svg" "image/svg+xml"
   "png" "image/png"
   "ico" "image/x-icon"
   "woff2" "font/woff2"
   "txt" "text/plain; charset=utf-8"})

(defn- content-type [path]
  (get content-types (str/lower-case (or (second (re-find #"\.([^./]+)$" path)) ""))
       "application/octet-stream"))

(def ^:private not-found
  {:status 404 :headers {"Content-Type" "text/plain"} :body "Not found"})

(defn- relative-path
  "The request path relative to the static root, or nil if it is unsafe.
  An extensionless path means the .html page, so /about serves about.html."
  [uri]
  (let [path (cond
               (str/ends-with? uri "/") (str uri "index.html")
               (not (re-find #"\.[^./]+$" uri)) (str uri ".html")
               :else uri)
        segments (remove str/blank? (str/split path #"/"))]
    (when (and (seq segments)
               (not-any? #{"." ".."} segments)
               (not-any? #(str/includes? % "\\") segments))
      (str/join "/" segments))))

(defn serve
  "Ring handler for GET requests. dir is a directory path, or nil to serve
  public/ from the classpath (as packaged in the uberjar)."
  [dir {:keys [request-method uri]}]
  (let [path (relative-path uri)
        body (when (and path (#{:get :head} request-method))
               (if dir
                 (let [f (io/file dir path)] (when (.isFile f) f))
                 (when-let [url (io/resource (str "public/" path))]
                   (when-not (str/ends-with? (str url) "/") (io/input-stream url)))))]
    (if body
      {:status 200
       :headers {"Content-Type" (content-type path)
                 ;; Vite puts a content hash in asset names, so they never change.
                 "Cache-Control" (if (str/starts-with? path "assets/")
                                   "public, max-age=31536000, immutable"
                                   "no-cache")}
       :body body}
      not-found)))
