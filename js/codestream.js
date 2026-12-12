/** GLOBALS **/
var heartbeat_msg = JSON.stringify({event: "heartbeat"});

var Codestream = function(address) {
   var self = this;

   /********* Private Member Variables *********/

   var ws;
   var address = address;
   var streaming = false;
   var missed_heartbeats = 0;
   var heartbeat = null;
   var session = null;  // {codename, codegroup} of the group we are in
   var callbacks = new Map();
   var onbeforeunload = this.disconnect; 
   var onopen = startStreaming;
   var onerror = this.disconnect;
   var onmessage = function (msg) {
      var codemessage = JSON.parse(msg.data);

      if (codemessage.event == "heartbeat") {
         missed_heartbeats = 0;
         streaming = true;
      }

      if (!callbacks.has(codemessage.event)) return;

      callbacks.get(codemessage.event).forEach(function (callback) {
         callback(codemessage.data);
      });
   };

   /********* Public Member Variables *********/

   // True while remote deltas are applied, so the editor's resulting
   // 'change' events are not echoed back to the server.
   this.applyingRemote = false;

   /********* Public Methods *********/


   Codestream.prototype.onevent = function(event_type, callback) {
      if (!callbacks.has(event_type)) callbacks.set(event_type, [callback]);
      else callbacks.get(event_type).push(callback);
      
   };

   Codestream.prototype.connect = function() {
      if (ws) {
         // Drop the old socket so it can't deliver events or start timers.
         ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
         ws.close();
      }
      missed_heartbeats = 0;
      ws = new WebSocket(address);
      ws.onbeforeunload = onbeforeunload;
      ws.onopen = onopen;
      ws.onerror = onerror;
      ws.onmessage = onmessage;
   };

   Codestream.prototype.disconnect = function() {
      ws.onclose = function() {};
      ws.close();
   };

   Codestream.prototype.setErrorCallback = function(error_func) {
      onerror = error_func;
      ws.onerror = error_func;
   };

   Codestream.prototype.requestToJoinGroup = function(codename, codegroup) {
      ws.send(JSON.stringify({
         event: "join_group",
         data: {
            codename: codename,
            codegroup: codegroup
         }
      }));
   };

   Codestream.prototype.setSession = function(codename, codegroup) {
      session = codename ? {codename: codename, codegroup: codegroup} : null;
   };

   Codestream.prototype.requestGroupInfo = function(codegroup) {
      ws.send(JSON.stringify({
         event: "group_info",
         data: {
            codegroup: codegroup
         }
      }));
   };

   Codestream.prototype.notifyDelta = function(delta) {
      if (!this.applyingRemote) {
         ws.send(JSON.stringify({
            event: "code_delta",
            data: {
               codename: codeworld.getCodename(),
               codegroup: codeworld.getCodegroupName(),
               delta: delta
            }
         }));
      }
   };

   Codestream.prototype.notifyTypingStatus = function(status) {
      ws.send(JSON.stringify({
         event: "typing_status",
         data: {
            codename: codeworld.getCodename(),
            codegroup: codeworld.getCodegroupName(),
            status: status
         }
      }));
   };

   Codestream.prototype.send = function(event_type, data) {
      ws.send(JSON.stringify({
         event: event_type,
         data: data
      }));
   };

   Codestream.prototype.isStreaming = function() {
      return streaming;
   };

    /********* Private Methods *********/

   function startStreaming() {
      // Rejoin our group after a reconnect.
      if (session) self.requestToJoinGroup(session.codename, session.codegroup);

      // One heartbeat timer for the life of the page, however many reconnects.
      if (heartbeat != null) return;
      heartbeat = setInterval(function() {
         try {
            missed_heartbeats++;
            if (missed_heartbeats >= 5) {
               streaming = false;
               self.connect();  // resets missed_heartbeats
               return;
            }
            if (ws.readyState === WebSocket.OPEN) ws.send(heartbeat_msg);
         } catch(e) {
            clearInterval(heartbeat);
            heartbeat = null;
            console.warn("Closing connection. Reason: " + e.message);
            ws.close();
       }
    }, 1000);
   };
};