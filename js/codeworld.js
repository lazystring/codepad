/******************************************************************
 * Represents the the collaboritive enviroment that users see after
 * joining a group.
 ******************************************************************/

var Codeworld = function(codestream) {
	var that = this;

	/********* Private Member Variables *********/
	var codename;
	var codegroup_name;
	var codegroup = new Set();
	var activeTimers = new Map();
	var coderTags = new Map();	// codename -> its tag element in the coder list
	var codestream = codestream;
	var codepad = new Codepad("c_cpp", "emacs");
	var codechat = new Codechat(codestream);
	var last_delta_time;
	var coder_list = document.getElementById("coderlist");

	/********* Event Listeners for the Codeworld *********/
	document.getElementById("reset-button").onclick = function() {codepad.clear()};
	document.getElementById("style-control").onchange = function() {
		codepad.setStyle(document.getElementById("style-control").value);
	};
	document.getElementById("lang-control").onchange = function() {
		var lang = document.getElementById("lang-control").value;
		codestream.send("lang_change", {
			codename: codename,
			codegroup: codegroup_name, 
			lang: lang
		});
		codepad.setLanguage(lang);
	};
	codepad.getEditor().on("change", function(e) {codestream.notifyDelta(e);});
	codestream.onevent("code_delta",  function(data) {that.applyCodeDelta(data);});
	codestream.onevent("user_joined", function(data) {that.addCoder(data.codename);});
	codestream.onevent("user_left", function(data) {that.removeCoder(data.codename);});
	codestream.onevent("lang_change", function(data) {
		codechat.update(data.codename + " changed the language to " + data.lang + ".");
		document.getElementById("lang-control").value = data.lang;
		codepad.setLanguage(data.lang);
	});
	codechat.onmessagecomposed = function(message) {codechat.send(codename, codegroup_name, message);};

	/********* Public Methods *********/

	Codeworld.prototype.show = function() {
		document.getElementById("codeworld").style.display = "block";
	};

	Codeworld.prototype.hide = function() {
		document.getElementById("codeworld").style.display = "none";
	};

	Codeworld.prototype.addCoder = function(codename) {
    	codegroup.add(codename);
    	that.addToCoderList(codename);
	};

	Codeworld.prototype.removeCoder = function(codename) {
    	codegroup.delete(codename);
    	that.removeFromCoderList(codename);
	};

	Codeworld.prototype.displayCodegroupName = function() {
		document.getElementById("codegroup-header").innerHTML = sanitize(codegroup_name);
	};

	Codeworld.prototype.applyCodeDelta = function(data) {
		var delta = data.delta;
    	codestream.applyingRemote = true;
    	try {
    		codepad.applyDeltas([delta]);
    	} finally {
    		codestream.applyingRemote = false;
    	}

    	var currentTimer = activeTimers.get(data.codename);
    	if (currentTimer !=  null) {
    		clearTimeout(currentTimer);
    		codepad.removeCodingMarker(data.codename);
    	} else {
    		setTagColor(data.codename, "#80e5ff");
    	}

    	codepad.setCodingMarker(data.codename, delta.end.row);

    	activeTimers.set(data.codename, setTimeout(function() {
    		setTagColor(data.codename, "");
    		activeTimers.delete(data.codename);
    		codepad.removeCodingMarker(data.codename);
    	}, 500));
	};

	Codeworld.prototype.applyDeltas = function(deltas) {
    	codestream.applyingRemote = true;	// Make sure the 'change' events don't get sent
    	try {
    		codepad.applyDeltas(deltas);
    	} finally {
    		codestream.applyingRemote = false;
    	}
	};

	/* Forget local state before the server's copy is reapplied on a rejoin. */
	Codeworld.prototype.reset = function() {
		activeTimers.forEach(function(timer, name) {
			clearTimeout(timer);
			codepad.removeCodingMarker(name);
		});
		activeTimers.clear();
		codegroup.clear();
		coder_list.innerHTML = "";
		coderTags.clear();
		codestream.applyingRemote = true;
		try {
			codepad.clear();
		} finally {
			codestream.applyingRemote = false;
		}
	};

	Codeworld.prototype.addToCoderList = function(codename) {
		if (coderTags.has(codename)) return;
		var tag = document.createElement("span");
		tag.className = "well well-sm codetag";
		tag.textContent = codename;
		coder_list.appendChild(tag);
		coder_list.appendChild(document.createTextNode(" "));
		coderTags.set(codename, tag);
	};

	Codeworld.prototype.removeFromCoderList = function(codename) {
		var tag = coderTags.get(codename);
		if (!tag) return;
		if (tag.nextSibling) coder_list.removeChild(tag.nextSibling);
		coder_list.removeChild(tag);
		coderTags.delete(codename);
	};

	/********* Private Methods *********/

	function setTagColor(codename, color) {
		var tag = coderTags.get(codename);
		if (tag) tag.style.backgroundColor = color;
	}

	Codeworld.prototype.setCodename = function(name) {
		codename = name; 
	};

	Codeworld.prototype.setCodegroupName = function(name) {
		codegroup_name = name;
	};

	Codeworld.prototype.setCodestream = function(stream) {
		codestream = stream;
	};

	Codeworld.prototype.setCodepad = function(cp) {
		codepad = cp;
	};

	Codeworld.prototype.getCodestream = function(stream) {
		return codestream;
	};

	Codeworld.prototype.getCodepad = function(stream) {
		return codepad;
	};

	Codeworld.prototype.getCodename = function(name) {
		return codename;
	};

	Codeworld.prototype.getCodegroupName = function(name) {
		return codegroup_name;
	};
};