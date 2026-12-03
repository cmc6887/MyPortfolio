/*
	Cinematic guided intro — self-contained, vanilla JS (no jQuery dependency).

	Coexists with the template's main.js without touching it:
	- Auto-starts only when the inline <head> boot gate added `intro-pending`
	  to <html> (first visit, no deep-link, motion allowed).
	- Hands off to the site purely via location.hash, which main.js's existing
	  hashchange listener turns into an animated article open.
	- Fails open: localStorage access is wrapped; if it throws, the intro simply
	  shows again next visit and never errors.
*/
(function () {
	'use strict';

	var intro = document.getElementById('intro');
	if (!intro) { return; }

	var docEl = document.documentElement;
	var body = document.body;
	var replayBtn = document.getElementById('intro-replay');
	var chapters = Array.prototype.slice.call(intro.querySelectorAll('.intro-chapter'));
	var dots = Array.prototype.slice.call(intro.querySelectorAll('.intro-dots [data-goto]'));
	var backBtn = intro.querySelector('[data-intro-back]');
	var total = chapters.length;

	var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

	var idx = 0;
	var active = false;
	var lastFocus = null;
	var typingTimer = null;
	var rafIds = [];

	// ---- Storage (fail-open) -------------------------------------------

	function markSeen() {
		try { localStorage.setItem('cc_introSeen', '1'); } catch (e) { /* private mode — ignore */ }
	}

	// ---- Number / typing effects ---------------------------------------

	function formatNum(v, decimals) {
		if (decimals > 0) { return v.toFixed(decimals); }
		return Math.round(v).toLocaleString('en-US');
	}

	function runCount(el) {
		var to = parseFloat(el.getAttribute('data-count-to'));
		var decimals = parseInt(el.getAttribute('data-decimals') || '0', 10);
		var suffix = el.getAttribute('data-suffix') || '';
		if (isNaN(to)) { return; }
		if (reduced) { el.textContent = formatNum(to, decimals) + suffix; return; }

		var duration = 1400;
		var start = null;
		function step(ts) {
			if (start === null) { start = ts; }
			var p = Math.min(1, (ts - start) / duration);
			var eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
			if (p < 1) {
				el.textContent = formatNum(to * eased, decimals) + suffix;
				rafIds.push(requestAnimationFrame(step));
			} else {
				el.textContent = formatNum(to, decimals) + suffix;
			}
		}
		rafIds.push(requestAnimationFrame(step));
	}

	function runTyping(el) {
		var full = el.getAttribute('data-type') || el.textContent;
		if (reduced) { el.textContent = full; return; }
		el.textContent = '';
		var i = 0;
		typingTimer = window.setInterval(function () {
			i += 1;
			el.textContent = full.slice(0, i);
			if (i >= full.length) { window.clearInterval(typingTimer); typingTimer = null; }
		}, 55);
	}

	function cancelEffects() {
		if (typingTimer) { window.clearInterval(typingTimer); typingTimer = null; }
		var t = intro.querySelector('.intro-type');
		if (t) { t.textContent = t.getAttribute('data-type') || t.textContent; }
		while (rafIds.length) { cancelAnimationFrame(rafIds.pop()); }
	}

	function triggerChapterEffects(target) {
		var typeEl = target.querySelector('.intro-type');
		if (typeEl) { runTyping(typeEl); }
		var nums = target.querySelectorAll('.intro-stat-num');
		for (var i = 0; i < nums.length; i++) { runCount(nums[i]); }
	}

	// ---- Splash entrance (WAAPI — unaffected by the is-preload freeze) ---

	function playSplash() {
		if (reduced) { return; }
		var ch0 = chapters[0];
		if (!ch0) { return; }
		var seq = [
			ch0.querySelector('.intro-name'),
			ch0.querySelector('.intro-role'),
			ch0.querySelector('.intro-lead'),
			ch0.querySelector('.intro-actions')
		];
		for (var k = 0; k < seq.length; k++) {
			var el = seq[k];
			if (!el || !el.animate) { continue; }
			el.animate(
				[
					{ opacity: 0, transform: 'translateY(16px)' },
					{ opacity: 1, transform: 'none' }
				],
				{ duration: 700, delay: k * 180, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }
			);
		}
	}

	// ---- Focus management ----------------------------------------------

	function focusableEls() {
		var nodes = intro.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
		return Array.prototype.filter.call(nodes, function (el) {
			return el.offsetParent !== null; // visible
		});
	}

	function moveFocus(target) {
		var first = target.querySelector('button:not([disabled]), a[href]');
		if (first) { first.focus(); return; }
		target.setAttribute('tabindex', '-1');
		target.focus();
	}

	function trapTab(e) {
		var f = focusableEls();
		if (!f.length) { return; }
		var first = f[0];
		var last = f[f.length - 1];
		if (e.shiftKey && document.activeElement === first) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && document.activeElement === last) {
			e.preventDefault();
			first.focus();
		}
	}

	// ---- Navigation -----------------------------------------------------

	function updateDots() {
		for (var i = 0; i < dots.length; i++) {
			if (i === idx) { dots[i].setAttribute('aria-current', 'true'); }
			else { dots[i].removeAttribute('aria-current'); }
		}
	}

	function goto(i, opts) {
		opts = opts || {};
		i = Math.max(0, Math.min(total - 1, i));
		cancelEffects();

		for (var c = 0; c < total; c++) {
			if (c === i) { continue; }
			chapters[c].hidden = true;
			chapters[c].setAttribute('aria-hidden', 'true');
			chapters[c].classList.remove('is-active');
		}

		var target = chapters[i];
		target.hidden = false;
		target.setAttribute('aria-hidden', 'false');

		if (opts.initial || reduced) {
			target.classList.add('is-active');
		} else {
			target.classList.remove('is-active');
			void target.offsetWidth; // force reflow so the transition runs
			target.classList.add('is-active');
		}

		idx = i;
		updateDots();
		if (backBtn) { backBtn.disabled = (idx === 0); }
		if (!opts.skipFocus) { moveFocus(target); }
		triggerChapterEffects(target);
	}

	function next() {
		if (idx < total - 1) { goto(idx + 1); }
		else { complete(); }
	}

	function back() {
		if (idx > 0) { goto(idx - 1); }
	}

	function skip() { complete(); }

	// ---- Start / complete / replay -------------------------------------

	function start() {
		if (active) { return; }
		active = true;
		if (replayBtn) { replayBtn.hidden = true; }
		docEl.classList.add('intro-pending');
		intro.classList.remove('is-leaving');
		intro.hidden = false;
		body.classList.add('is-intro-active');
		lastFocus = document.activeElement;
		idx = 0;
		// Don't focus the Begin button while the splash is still animating it in;
		// focus the dialog itself so the first Tab steps into the controls.
		goto(0, { initial: true, skipFocus: true });
		intro.setAttribute('tabindex', '-1');
		try { intro.focus(); } catch (e) { /* ignore */ }
		playSplash();
		bindKeys();
	}

	function complete(hash) {
		if (!active) { return; }
		active = false;
		markSeen();
		cancelEffects();
		unbindKeys();

		var finished = false;
		function done() {
			if (finished) { return; }
			finished = true;
			intro.hidden = true;
			intro.removeEventListener('transitionend', onEnd);
			if (replayBtn) { replayBtn.hidden = false; }
			restoreFocus();
			if (hash) {
				// Reveal the hub first, then hand off to main.js via the hash.
				requestAnimationFrame(function () { location.hash = hash; });
			}
		}
		function onEnd(e) {
			if (e.target === intro && e.propertyName === 'opacity') { done(); }
		}

		intro.classList.add('is-leaving');
		docEl.classList.remove('intro-pending'); // reveal #wrapper behind
		body.classList.remove('is-intro-active');

		if (reduced) {
			done();
		} else {
			intro.addEventListener('transitionend', onEnd);
			window.setTimeout(done, 700); // fallback if transitionend doesn't fire
		}
	}

	function restoreFocus() {
		var hub = document.querySelector('#header .content h1') || document.querySelector('#header a');
		if (hub) {
			if (hub.tagName === 'H1') { hub.setAttribute('tabindex', '-1'); }
			try { hub.focus(); } catch (e) { /* ignore */ }
		} else if (lastFocus && lastFocus.focus) {
			try { lastFocus.focus(); } catch (e2) { /* ignore */ }
		}
	}

	// ---- Keyboard -------------------------------------------------------

	function onKey(e) {
		if (!active) { return; }
		switch (e.key) {
			case 'ArrowRight':
				e.preventDefault(); e.stopImmediatePropagation(); next(); break;
			case 'ArrowLeft':
				e.preventDefault(); e.stopImmediatePropagation(); back(); break;
			case 'Escape':
				e.preventDefault(); e.stopImmediatePropagation(); skip(); break;
			case 'Tab':
				trapTab(e); break;
			default:
				break;
		}
	}

	function bindKeys() { document.addEventListener('keydown', onKey, true); }
	function unbindKeys() { document.removeEventListener('keydown', onKey, true); }

	// ---- Touch swipe (optional, low-risk) ------------------------------

	var touchX = null;
	function onTouchStart(e) { touchX = e.changedTouches[0].clientX; }
	function onTouchEnd(e) {
		if (touchX === null) { return; }
		var dx = e.changedTouches[0].clientX - touchX;
		touchX = null;
		if (Math.abs(dx) < 50) { return; }
		if (dx < 0) { next(); } else { back(); }
	}

	// ---- Wiring ---------------------------------------------------------

	function clickHandler(handler) {
		return function (e) { e.preventDefault(); handler.call(this, e); };
	}

	function wire() {
		var nextEls = intro.querySelectorAll('[data-intro-next]');
		var backEls = intro.querySelectorAll('[data-intro-back]');
		var skipEls = intro.querySelectorAll('[data-intro-skip]');
		var enterEls = intro.querySelectorAll('[data-intro-enter]');
		var i;
		for (i = 0; i < nextEls.length; i++) { nextEls[i].addEventListener('click', clickHandler(next)); }
		for (i = 0; i < backEls.length; i++) { backEls[i].addEventListener('click', clickHandler(back)); }
		for (i = 0; i < skipEls.length; i++) { skipEls[i].addEventListener('click', clickHandler(skip)); }
		for (i = 0; i < enterEls.length; i++) {
			enterEls[i].addEventListener('click', clickHandler(function () {
				complete(this.getAttribute('data-hash') || null);
			}));
		}
		for (i = 0; i < dots.length; i++) {
			dots[i].addEventListener('click', clickHandler(function () {
				goto(parseInt(this.getAttribute('data-goto'), 10) || 0);
			}));
		}
		var stage = intro.querySelector('.intro-stage');
		if (stage) {
			stage.addEventListener('touchstart', onTouchStart, { passive: true });
			stage.addEventListener('touchend', onTouchEnd, { passive: true });
		}
		if (replayBtn) { replayBtn.addEventListener('click', clickHandler(start)); }
	}

	// ---- Init -----------------------------------------------------------

	window.__introReady = true; // tells the boot-script watchdog we're alive
	wire();

	if (docEl.classList.contains('intro-pending')) {
		start();
	} else if (replayBtn) {
		// Returning visitor / deep-link / reduced-motion: offer the replay link.
		replayBtn.hidden = false;
	}

})();
