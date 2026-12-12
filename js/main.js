"use strict";

/* Initialize the codestream for communicating with the server  */
var server_name = "codepad.us"
var codestream = new Codestream("ws://" + server_name + ":8081/web-socket");

/* Initialize the 'Codeform' for user input */
var codeform = new Codeform(codestream);

/* Initialize the 'Codeworld' */
var codeworld = new Codeworld(codestream);
codestream.onevent("heartbeat", codeform.updateServerInfo);
codestream.connect();
window.onload = codeform.validateInput;
codestream.setErrorCallback(function() {
	// While in a group, keep retrying in the background; we rejoin once the
	// server is back.
	if (joined) return;
	codeworld.hide();
	codeform.show();
	codeform.serverError();
});

codestream.onevent("join_group_response", handleJoinGroupResponse);

var joined = false;

function handleJoinGroupResponse(data) {
	if (joined && data.status != "ok") {
		// Rejoining after a reconnect failed; go back to the form.
		joined = false;
		codestream.setSession(null, null);
		codeworld.hide();
		codeform.show();
		document.getElementById("codepad-footer").style.display = "block";
	}

	if (data.status == "codename_taken") {
		codeform.displayCodenameError("codename taken");
		codeform.disableSubmit();
	} else if (data.status == "codename_invalid") {
		codeform.displayCodenameError("codename invalid");
		codeform.disableSubmit();
	} else if (data.status == "codegroup_invalid") { 
		codeform.displayCodegroupError("codegroup invalid");
		codeform.disableSubmit();
	} else if (data.status == "codegroup_full") { 
		codeform.displayCodegroupError("codegroup is full");
		codeform.disableSubmit();
	} else if (joined) {
		// Reconnected. Groups are deleted when their last coder leaves, so if
		// we are the only coder, the server has just recreated the group
		// empty (for example after a restart): give it our copy of the code.
		// Otherwise, the server's copy wins.
		var editor = codeworld.getCodepad().getEditor();
		var ours = editor.getValue();
		codeworld.reset();
		if (data.users.length == 1) {
			editor.setValue(ours, 1);	// not remote, so this is sent to the server
		} else {
			codeworld.applyDeltas(data.deltas);
		}
		data.users.forEach(function(codename) {
			codeworld.addCoder(codename);
		});
	} else {
		joined = true;
		codestream.setSession(codeform.getCodename(), codeform.getCodegroupName());
		codeform.hide();
		document.getElementById("codepad-footer").style.display="none";
		codeworld.setCodename(codeform.getCodename());
		codeworld.setCodegroupName(codeform.getCodegroupName());
		codeworld.applyDeltas(data.deltas);
		codeworld.show();
		codeworld.displayCodegroupName();
		data.users.forEach(function(codename) {
			codeworld.addCoder(codename);
		});

		codeform.disableGroupInfoRequest();
	}
};

function htmlEncodeString(raw) {
	return raw.replace(/[\u00A0-\u9999<>\&"'`]/gim, function(str) {
		return '&#' + str.charCodeAt(0) + ';';
	});
}

function sanitize(message) {
	return htmlEncodeString(message.trim());
};




