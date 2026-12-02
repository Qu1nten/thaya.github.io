// --- IMAGE LIGHTBOX ---
// Built here (not in the HTML) on every page with project images. Click or
// tap an image to view it large:
//   close     x button, Esc, or a click/tap on the background
//   browse    < > buttons, arrow keys, or swipe left/right on touch screens
//   zoom      mouse wheel or pinch (towards the cursor/fingers), double-click
//             or double-tap to zoom in/out; drag to move around
// A counter (3 / 7) and the image's alt text are shown underneath.
const modal = (function () {
    const images = Array.from(document.querySelectorAll('.image-grid img'));
    if (!images.length) return null;

    const box = document.createElement('div');
    box.className = 'modal';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Afbeelding vergroot');
    box.innerHTML =
        '<button type="button" class="modal-close" aria-label="Sluiten">x</button>' +
        '<button type="button" class="arrow left-arrow" aria-label="Vorige afbeelding">&lt;</button>' +
        '<button type="button" class="arrow right-arrow" aria-label="Volgende afbeelding">&gt;</button>' +
        '<img class="modal-content" alt="">' +
        '<div class="modal-footer">' +
            '<div class="modal-alt-text"></div>' +
            '<div class="modal-counter" aria-live="polite"></div>' +
        '</div>';
    document.body.appendChild(box);

    const img = box.querySelector('.modal-content');
    const caption = box.querySelector('.modal-alt-text');
    const counter = box.querySelector('.modal-counter');
    const closeBtn = box.querySelector('.modal-close');
    const prevBtn = box.querySelector('.left-arrow');
    const nextBtn = box.querySelector('.right-arrow');
    const buttons = [closeBtn, prevBtn, nextBtn];
    if (images.length < 2) box.classList.add('single');

    const MIN_SCALE = 0.4;   // zoom out to 40% of the fitted size
    const MAX_SCALE = 5;
    let index = 0;
    let scale = 1, x = 0, y = 0;   // zoom and pan of the large image
    let lastFocus = null;

    // --- Showing images ---
    function apply() {
        img.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`;
        img.classList.toggle('zoomed', scale > 1);
    }

    function resetZoom() {
        scale = 1; x = 0; y = 0;
        apply();
    }

    // Zoom to newScale keeping the point under (cx, cy) in place
    function zoomAt(cx, cy, newScale) {
        newScale = Math.min(Math.max(newScale, MIN_SCALE), MAX_SCALE);
        const k = newScale / scale;
        x -= (cx - window.innerWidth / 2 - x) * (k - 1);
        y -= (cy - window.innerHeight / 2 - y) * (k - 1);
        scale = newScale;
        if (scale <= 1) { x = 0; y = 0; }   // not enlarged: keep it centred
        apply();
    }

    function show(i) {
        index = (i + images.length) % images.length;
        const source = images[index];
        img.src = source.currentSrc || source.src;
        img.alt = source.alt;
        img.classList.toggle('blend', source.classList.contains('blend'));
        caption.textContent = source.alt;
        counter.textContent = images.length > 1 ? `${index + 1} / ${images.length}` : '';
        resetZoom();
        // Fetch the neighbours now so browsing feels instant
        [index + 1, index - 1].forEach(n => {
            const s = images[(n + images.length) % images.length];
            if (!s.complete) new Image().src = s.currentSrc || s.src;
        });
    }

    function isOpen() {
        return box.classList.contains('open');
    }

    function open(i) {
        lastFocus = document.activeElement;
        show(i);
        // Lock the page behind; pad for the vanished scrollbar so nothing shifts
        const scrollbar = window.innerWidth - document.documentElement.clientWidth;
        document.documentElement.style.setProperty('--scrollbar', scrollbar + 'px');
        document.documentElement.classList.add('modal-open');
        box.classList.add('open');
        closeBtn.focus({ preventScroll: true });
    }

    function close() {
        box.classList.remove('open');
        document.documentElement.classList.remove('modal-open');
        resetZoom();
        if (lastFocus) lastFocus.focus({ preventScroll: true });
    }

    const next = () => show(index + 1);
    const prev = () => show(index - 1);

    // --- Opening: click, or Enter/Space when an image has keyboard focus ---
    images.forEach((image, i) => {
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        if (!image.getAttribute('aria-label')) {
            image.setAttribute('aria-label', (image.alt ? image.alt + ' – ' : '') + 'vergroot afbeelding');
        }
        image.addEventListener('click', () => open(i));
        image.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i); }
        });
    });

    closeBtn.addEventListener('click', close);
    prevBtn.addEventListener('click', prev);
    nextBtn.addEventListener('click', next);

    // --- Keyboard ---
    window.addEventListener('keydown', (e) => {
        if (!isOpen()) return;
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowRight') next();
        else if (e.key === 'ArrowLeft') prev();
        else if (e.key === 'Tab') {
            // Keep focus inside the lightbox
            const focusable = buttons.filter(b => b.offsetParent !== null);
            const at = focusable.indexOf(document.activeElement);
            const to = e.shiftKey ? at - 1 : at + 1;
            e.preventDefault();
            focusable[(to + focusable.length) % focusable.length].focus();
        }
    });

    // --- Mouse wheel zoom ---
    box.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoomAt(e.clientX, e.clientY, scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    }, { passive: false });

    // --- Drag, swipe and pinch (mouse and touch, via pointer events) ---
    const pointers = new Map();   // pointerId -> {x, y}
    let moved = false;            // a drag happened: don't treat it as a click
    let travel = 0;               // distance moved since the press
    let downTarget = null;        // where the press started (pointer capture
                                  // retargets the later events to the box)
    let swipeX = 0;               // horizontal finger travel at scale 1
    let pinchDist = 0;
    let lastTap = 0;

    const midpoint = () => {
        const [a, b] = Array.from(pointers.values());
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };

    // Stop the browser's own "drag the picture out" behaviour, so pressing
    // on the image moves it around instead
    img.draggable = false;
    img.addEventListener('dragstart', (e) => e.preventDefault());

    box.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        if (e.pointerType === 'mouse') e.preventDefault();   // no native drag or text selection
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) { moved = false; travel = 0; swipeX = 0; downTarget = e.target; }
        if (pointers.size === 2) pinchDist = midpoint().d;
        if (downTarget === img) img.classList.add('dragging');
        // Keep receiving moves when the pointer leaves the image mid-drag
        try { box.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    });

    box.addEventListener('pointermove', (e) => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        if (pointers.size === 2) {
            const before = midpoint();
            p.x = e.clientX; p.y = e.clientY;
            const after = midpoint();
            x += after.x - before.x;
            y += after.y - before.y;
            zoomAt(after.x, after.y, scale * (after.d / pinchDist));
            pinchDist = after.d;
            moved = true;
            return;
        }
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        travel += Math.abs(dx) + Math.abs(dy);
        if (travel > 5) moved = true;
        if (e.pointerType !== 'mouse' && scale <= 1) {
            // Swipe: the image follows the finger sideways
            swipeX += dx;
            x = swipeX;
            apply();
        } else {
            x += dx; y += dy;
            apply();
        }
    });

    function endPointer(e) {
        if (!pointers.has(e.pointerId)) return;
        pointers.delete(e.pointerId);
        img.classList.remove('dragging');
        if (pointers.size === 1) {
            pinchDist = 0;
            return;
        }
        if (pointers.size > 0) return;
        if (e.pointerType !== 'mouse' && scale <= 1 && moved) {
            if (swipeX < -60) next();
            else if (swipeX > 60) prev();
            else resetZoom();
            return;
        }
        // Double-tap to zoom (touch)
        if (e.pointerType !== 'mouse' && !moved && downTarget === img) {
            const now = Date.now();
            if (now - lastTap < 300) {
                zoomAt(e.clientX, e.clientY, scale !== 1 ? 1 : 2.5);
                lastTap = 0;
                moved = true;   // not a click-to-close
            } else {
                lastTap = now;
            }
        }
    }
    box.addEventListener('pointerup', endPointer);
    box.addEventListener('pointercancel', endPointer);

    // Double-click to zoom (mouse)
    img.addEventListener('dblclick', (e) => {
        zoomAt(e.clientX, e.clientY, scale !== 1 ? 1 : 2.5);
    });

    // A click (or tap) on the background closes, unless it ended a drag
    box.addEventListener('click', (e) => {
        if (moved) { moved = false; return; }
        if (e.target.closest('button')) return;
        if (downTarget !== img) close();
    });

    return box;
})();

// --- SMOOTH (INERTIA) WHEEL SCROLLING ---
// Mouse-wheel steps glide to their destination instead of jumping. Only for
// real mouse wheels: touchpads and touchscreens already scroll smoothly and
// are left alone, and visitors who prefer reduced motion keep native scrolling.
// Anchor jumps are handled by `scroll-behavior: smooth` in styles.css.
(function () {
    const fineMouse = window.matchMedia('(pointer: fine)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fineMouse || reducedMotion) return;

    const EASE = 13;          // higher = snappier/shorter glide, lower = floatier
    const MAX_LEAD = 1.2;     // target can run at most this many screens ahead
    let target = window.scrollY;
    let current = window.scrollY;
    let lastSet = window.scrollY;
    let animating = false;
    let lastTime = 0;

    const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight;

    function stop() {
        animating = false;
        target = current = lastSet = window.scrollY;
    }

    function frame(now) {
        if (!animating) return;
        // rAF timestamps can be a little older than the wheel event; clamp so
        // the first step never runs backwards
        const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
        lastTime = now;
        current += (target - current) * (1 - Math.exp(-EASE * dt));
        if (Math.abs(target - current) < 0.5) current = target;
        // 'instant' overrides the CSS smooth behaviour for each tiny step
        window.scrollTo({ top: current, behavior: 'instant' });
        lastSet = window.scrollY;
        if (current === target) animating = false;
        else requestAnimationFrame(frame);
    }

    // Touchpads send many small or fractional steps (Chrome/Safari also report
    // wheelDeltaY = -3 * deltaY for them); a mouse wheel sends big whole notches.
    function isTrackpad(e) {
        if (e.deltaMode !== 0) return false;                        // line/page steps: a wheel
        if (e.wheelDeltaY && e.wheelDeltaY === -3 * e.deltaY) return true;
        if (!Number.isInteger(e.deltaY)) return true;
        return Math.abs(e.deltaY) < 50;
    }

    // Leave the wheel alone where something else should handle it.
    function shouldIgnore(e) {
        if (e.ctrlKey || e.defaultPrevented) return true;                  // pinch / zoom, or handled already
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return true;         // horizontal scroll
        if (modal && modal.classList.contains('open')) return true;       // image lightbox open
        if (isTrackpad(e)) return true;                                   // touchpad: native is smoother
        for (let el = e.target; el && el !== document.body; el = el.parentElement) {
            const oy = getComputedStyle(el).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return true;
        }
        return false;
    }

    window.addEventListener('wheel', (e) => {
        if (shouldIgnore(e)) {
            if (animating) stop();   // hand over without a tug-of-war
            return;
        }
        e.preventDefault();

        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= 16;                      // lines
        else if (e.deltaMode === 2) delta *= window.innerHeight; // pages

        if (!animating) {
            current = target = lastSet = window.scrollY;
            lastTime = performance.now();
            animating = true;
            requestAnimationFrame(frame);
        }
        const lead = window.innerHeight * MAX_LEAD;
        target = Math.max(0, Math.min(target + delta, maxScroll(), current + lead));
        target = Math.max(target, current - lead);
    }, { passive: false });

    // Something else moved the page (find-in-page, a script, the scrollbar):
    // stop gliding instead of pulling it back
    window.addEventListener('scroll', () => {
        if (animating && Math.abs(window.scrollY - lastSet) > 3) stop();
    }, { passive: true });

    // Keyboard, scrollbar dragging and anchor links take over immediately.
    window.addEventListener('keydown', stop);
    window.addEventListener('pointerdown', stop);
    window.addEventListener('resize', () => { if (!animating) stop(); });
})();

// --- BACK TO TOP ARROW ---
// A ^ in the bottom-right corner on every page. It fades in once the page
// is scrolled (body.scrolled, set below) and glides back to the top.
(function () {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'to-top';
    button.setAttribute('aria-label', 'Terug naar boven');
    button.textContent = '^';
    button.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        button.blur(); // don't leave the focus ring behind once it fades out
    });
    document.body.appendChild(button);
})();

// --- NAV EDGE ON SCROLL ---
// Sets --edge (0 → 1 over the first 30px) for the grainy fade under the nav
function updateNavOnScroll() {
    document.body.classList.toggle('scrolled', window.scrollY > 60);
    document.body.style.setProperty('--edge', Math.min(window.scrollY / 30, 1).toFixed(3));
}
window.addEventListener('scroll', updateNavOnScroll, { passive: true });
updateNavOnScroll(); // Correct state when the page loads already scrolled

// --- FADE IMAGES IN ONCE LOADED ---
// Images stay hidden until fully downloaded, then fade in (.loaded in
// styles.css), so nothing appears half-drawn. Failed images are released
// too, so their alt text isn't stuck invisible.
document.querySelectorAll('.image-grid img, .about-photo').forEach(img => {
    const show = () => img.classList.add('loaded');
    if (img.complete) show();
    else {
        img.addEventListener('load', show, { once: true });
        img.addEventListener('error', show, { once: true });
    }
});

// --- ACTIVE PROJECT CARD ON TOUCH SCREENS ---
// Phones can't hover, so the stamp card closest to the middle of the screen
// gets .is-active: it lights up and shows its name, like hovering on desktop.
(function () {
    const cards = document.querySelectorAll('.card-stamp');
    if (!cards.length) return;
    const touchLayout = window.matchMedia('(hover: none), (max-width: 768px)');
    let active = null;
    let queued = false;

    function setActive(card) {
        if (card === active) return;
        if (active) active.classList.remove('is-active');
        if (card) card.classList.add('is-active');
        active = card;
    }

    function update() {
        queued = false;
        if (!touchLayout.matches) { setActive(null); return; }
        const middle = window.innerHeight / 2;
        let best = null;
        let bestDist = Infinity;
        cards.forEach(card => {
            const r = card.getBoundingClientRect();
            if (r.bottom < 0 || r.top > window.innerHeight) return; // off screen
            const dist = Math.abs(r.top + r.height / 2 - middle);
            if (dist < bestDist) { bestDist = dist; best = card; }
        });
        setActive(best);
    }

    function queue() {
        if (!queued) { queued = true; requestAnimationFrame(update); }
    }

    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    touchLayout.addEventListener('change', queue);
    update();
})();

// --- ACTIVE NAV LINK ---
// The nav link for the section you're in stays green (.active):
//   Over mij   on the about page
//   Projecten  on the homepage and on every project page
//   Contact    after clicking it, until the contact section is scrolled
//              out of view again (Projecten / Over mij take back over then)
(function () {
    const nav = document.querySelector('nav');
    if (!nav) return;
    const link = (part) => nav.querySelector(`a[href*="${part}"]`);
    const aboutLink = link('about');
    const projectsLink = link('projects');
    const contactLink = link('contact');
    const section = document.getElementById('contact');

    const path = location.pathname.replace(/\.html$/, '').replace(/\/$/, '');
    // Homepage (project grid) and project pages (prev/next links) count as
    // Projecten; anything else, like the 404 page, has no green link
    const onProjects = document.querySelector('.projects-grid, .project-nav');
    const pageLink = path === '/about' ? aboutLink : (onProjects ? projectsLink : null);

    function setActive(a) {
        [aboutLink, projectsLink, contactLink].forEach(l => {
            if (!l) return;
            l.classList.toggle('active', l === a);
            if (l === a) l.setAttribute('aria-current', l === contactLink ? 'location' : 'page');
            else l.removeAttribute('aria-current');
        });
    }
    setActive(pageLink);

    if (!contactLink || !section) return;
    let contactActive = false;
    contactLink.addEventListener('click', () => {
        contactActive = true;
        setActive(contactLink);
    });
    // Hand the green back once the contact section has left the screen
    new IntersectionObserver((entries) => {
        if (contactActive && !entries[0].isIntersecting) {
            contactActive = false;
            setActive(pageLink);
        }
    }).observe(section);
})();

// --- CONTACT BUTTON FLASH ANIMATION ---
const contactNavLink = document.querySelector('nav a[href*="contact"]');
const contactSection = document.getElementById('contact');
const socialIcons = document.querySelectorAll('.contact-info a');

let isTargetingContact = false;

// 1. The Animation Trigger (Reusable)
function triggerContactWave() {
    socialIcons.forEach((icon, index) => {
        // Reset animation state
        icon.classList.remove('flash-active');
        void icon.offsetWidth; // Trigger Reflow to restart animation

        // Start animation
        icon.classList.add('flash-active');
    });
}

// 2. The Observer (Handles the "Scroll To" case)
if (contactSection && socialIcons.length > 0) {
    const observer = new IntersectionObserver((entries) => {
        const entry = entries[0];
        
        // Only trigger if we are scrolling to it via the button
        if (entry.isIntersecting && isTargetingContact) {
            triggerContactWave();
            isTargetingContact = false; // Reset flag so it doesn't loop
        }
    }, { threshold: 0.1 }); // Low threshold so it triggers as soon as it appears

    observer.observe(contactSection);
}

// 3. The Click Listener (Handles both "Scroll To" and "Already There")
if (contactNavLink) {
    contactNavLink.addEventListener('click', () => {
        isTargetingContact = true;

        // Check if the contact section is ALREADY visible
        const rect = contactSection.getBoundingClientRect();
        const isVisible = (
            rect.top < window.innerHeight && 
            rect.bottom >= 0
        );

        if (isVisible) {
            // We are already there, so play immediately!
            triggerContactWave();
            isTargetingContact = false; // Reset flag immediately
        }
        // If not visible, the Observer above will catch it when the scroll finishes.
    });
}




// --- VIDEO AUTOPLAY + PER-VIDEO SOUND TOGGLE ---
// Videos always autoplay muted (the only autoplay browsers allow everywhere).
// Each video gets a speaker button in its top-right corner; clicking it is a
// user gesture, so the browser permits sound and the volume fades up to
// TARGET_VOLUME. Unmuting one video mutes the others, so side-by-side videos
// never play sound over each other.
const soundVideos = document.querySelectorAll('video');

if (soundVideos.length > 0) {
    const TARGET_VOLUME = 0.3;
    const FADE_MS = 800;

    const ICON_SOUND_OFF = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/></svg>';
    const ICON_SOUND_ON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';

    // Fade a video's volume to a target; a new fade cancels the previous one.
    function fadeVolume(video, target, onDone) {
        const token = (video._fadeToken = (video._fadeToken || 0) + 1);
        const from = video.volume;
        const start = performance.now();
        function step(now) {
            if (video._fadeToken !== token) return; // superseded
            // rAF timestamps can precede the captured start time; clamp to 0
            // so the volume never leaves [0, 1] (which throws).
            const progress = Math.min(Math.max((now - start) / FADE_MS, 0), 1);
            video.volume = from + (target - from) * progress;
            if (progress < 1) requestAnimationFrame(step);
            else if (onDone) onDone();
        }
        requestAnimationFrame(step);
    }

    function setButtonState(video, button) {
        button.innerHTML = video.muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
        button.setAttribute('aria-label', video.muted ? 'Geluid aanzetten' : 'Geluid uitzetten');
    }

    function unmute(video) {
        // Silence the other videos first so sounds never overlap.
        soundVideos.forEach(other => {
            if (other !== video) other.muted = true;
        });
        video._fading = true;
        video.volume = 0;
        video.muted = false;
        fadeVolume(video, TARGET_VOLUME, () => { video._fading = false; });
    }

    function mute(video) {
        video._fadeToken = (video._fadeToken || 0) + 1; // cancel a running fade
        video._fading = false;
        video.muted = true;
    }

    soundVideos.forEach(video => {
        video.setAttribute('playsinline', ''); // iOS: play inline, not fullscreen
        video.muted = true;

        // Wrap the video so the button can sit in its top-right corner. The
        // wrapper takes over the video's slot in the layout: it inherits a
        // width attribute (e.g. the 50% used by older pages) if present,
        // otherwise it simply fills the container like .video does.
        const wrap = document.createElement('div');
        wrap.className = 'video-sound-wrap';
        const widthAttr = video.getAttribute('width');
        if (widthAttr) {
            wrap.style.width = widthAttr.includes('%') ? widthAttr : widthAttr + 'px';
            video.style.width = '100%';
        }
        video.parentNode.insertBefore(wrap, video);
        wrap.appendChild(video);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'video-sound-btn';
        setButtonState(video, button);
        button.addEventListener('click', () => {
            if (video.muted) unmute(video); else mute(video);
        });
        wrap.appendChild(button);

        // Clicking the video toggles sound instead of pausing it. A
        // transparent overlay catches the clicks so the browser's native
        // click-to-pause never fires; the strip over the control bar stays
        // uncovered so the controls keep working.
        const clickCatcher = document.createElement('div');
        clickCatcher.className = 'video-click-catcher';
        clickCatcher.addEventListener('click', () => {
            if (video.muted) unmute(video); else mute(video);
        });
        clickCatcher.addEventListener('dblclick', () => {
            // Keep double-click-to-fullscreen working (it unmutes below).
            if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
            else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
        });
        wrap.appendChild(clickCatcher);

        // iPhones use their own fullscreen event for videos.
        video.addEventListener('webkitbeginfullscreen', () => {
            if (video.muted) unmute(video);
        });

        // If the play attempt raced ahead of the download, start the video
        // once its data arrives.
        video.addEventListener('loadeddata', () => ensurePlaying(video));

        // Keep the button in sync when sound is toggled via the native
        // controls too (muting others on unmute included).
        video.addEventListener('volumechange', () => {
            setButtonState(video, button);
            if (!video.muted && !video._fading) {
                soundVideos.forEach(other => {
                    if (other !== video) other.muted = true;
                });
                // Native unmute can restore a 0 volume — make it audible.
                if (video.volume === 0) video.volume = TARGET_VOLUME;
            }
        });
    });

    // Going fullscreen should always come with sound.
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(evt => {
        document.addEventListener(evt, () => {
            const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
            if (fsEl && fsEl.tagName === 'VIDEO' && fsEl.muted) unmute(fsEl);
        });
    });

    // Keep videos playing: start muted playback, and if even that is blocked
    // (rare), retry on the visitor's first interaction.
    function ensurePlaying(video) {
        if (!video.paused) return;
        const attempt = video.play();
        if (attempt) attempt.catch(() => {});
    }

    function playAll() {
        soundVideos.forEach(ensurePlaying);
    }

    const retryEvents = ['pointerdown', 'keydown', 'touchend'];
    const retryOnce = () => {
        retryEvents.forEach(evt => document.removeEventListener(evt, retryOnce));
        playAll();
    };
    retryEvents.forEach(evt => document.addEventListener(evt, retryOnce));

    playAll();

    // Returning via the back/forward cache can leave videos paused.
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) playAll();
    });
}
