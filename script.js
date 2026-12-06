// script.js - VIVEKVISUALS High-Performance Interactive Engine

(() => {
    "use strict";

    const isNativeApp = Boolean(
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === "function" &&
        window.Capacitor.isNativePlatform()
    );
    if (isNativeApp && document.body) {
        document.body.classList.add("is-native-app");
    }

    // ==========================================
    // 1. ZERO-LAG SCROLL BACKGROUND CANVAS
    // ==========================================
    const canvas = document.getElementById("video-canvas");
    const context = canvas ? canvas.getContext("2d", { alpha: false }) : null;
    const FRAME_COUNT = 60;
    const framePath = (index) => `assets/frames/frame_${index.toString().padStart(2, "0")}.jpg`;
    const frames = new Array(FRAME_COUNT);
    const loadedFlags = new Array(FRAME_COUNT).fill(false);

    let canvasWidth = 0;
    let canvasHeight = 0;
    let maxScrollTop = 1;
    let currentFrameIndex = 0;
    let drawnFrameIndex = -1;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);

    function syncCanvasSize() {
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
        const w = Math.max(1, Math.floor(window.innerWidth * dpr));
        const h = Math.max(1, Math.floor(window.innerHeight * dpr));

        if (w !== canvasWidth || h !== canvasHeight) {
            canvasWidth = w;
            canvasHeight = h;
            canvas.width = w;
            canvas.height = h;
            drawnFrameIndex = -1;
        }
        maxScrollTop = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    }

    function renderFrame(index) {
        if (!context || !canvas) return;
        const img = frames[index];
        if (!img || !img.complete || img.naturalWidth === 0) return;

        if (canvasWidth === 0 || canvasHeight === 0) {
            syncCanvasSize();
        }

        const canvasRatio = canvasWidth / canvasHeight;
        const imgRatio = img.naturalWidth / img.naturalHeight;

        let drawWidth = canvasWidth;
        let drawHeight = canvasHeight;
        let offsetX = 0;
        let offsetY = 0;

        if (canvasRatio > imgRatio) {
            drawHeight = canvasWidth / imgRatio;
            offsetY = (canvasHeight - drawHeight) / 2;
        } else {
            drawWidth = canvasHeight * imgRatio;
            offsetX = (canvasWidth - drawWidth) / 2;
        }

        context.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
        drawnFrameIndex = index;
    }

    function findNearestLoadedFrame(target) {
        if (loadedFlags[target]) return target;
        for (let offset = 1; offset < FRAME_COUNT; offset++) {
            if (target - offset >= 0 && loadedFlags[target - offset]) return target - offset;
            if (target + offset < FRAME_COUNT && loadedFlags[target + offset]) return target + offset;
        }
        return -1;
    }

    function loadSingleFrame(index) {
        return new Promise((resolve) => {
            if (frames[index]) {
                resolve();
                return;
            }
            const img = new Image();
            img.decoding = "async";
            img.onload = () => {
                loadedFlags[index] = true;
                if (index === 0 || index === currentFrameIndex) {
                    renderFrame(index);
                }
                resolve();
            };
            img.onerror = () => resolve();
            img.src = framePath(index);
            frames[index] = img;
        });
    }

    function streamRemainingFrames() {
        if (prefersReducedMotion || saveData) return;
        let nextIndex = 1;
        const BATCH_SIZE = 3;

        const schedule = window.requestIdleCallback
            ? (fn) => window.requestIdleCallback(fn, { timeout: 300 })
            : (fn) => setTimeout(fn, 32);

        function loadBatch() {
            if (nextIndex >= FRAME_COUNT) return;
            const batch = [];
            for (let i = 0; i < BATCH_SIZE && nextIndex < FRAME_COUNT; i++, nextIndex++) {
                batch.push(loadSingleFrame(nextIndex));
            }
            Promise.all(batch).then(() => {
                if (nextIndex < FRAME_COUNT) {
                    schedule(loadBatch);
                }
            });
        }

        schedule(loadBatch);
    }

    if (canvas && context) {
        syncCanvasSize();
        loadSingleFrame(0);
        if (document.readyState === "complete") {
            streamRemainingFrames();
        } else {
            window.addEventListener("load", streamRemainingFrames, { once: true });
        }
    }

    // ==========================================
    // 2. SINGLE COALESCED SCROLL & RESIZE LOOP
    // ==========================================
    const siteHeader = document.getElementById("siteHeader");
    const parallaxWrappers = document.querySelectorAll(".parallax-wrapper");
    let scrollTicking = false;
    let resizeTimer = null;

    function handleScrollFrame() {
        scrollTicking = false;
        const scrollY = window.scrollY || window.pageYOffset || 0;

        if (siteHeader) {
            siteHeader.classList.toggle("scrolled", scrollY > 24);
        }

        if (canvas && !prefersReducedMotion) {
            const scrollFraction = Math.max(0, Math.min(1, scrollY / maxScrollTop));
            const targetIndex = Math.min(FRAME_COUNT - 1, Math.floor(scrollFraction * FRAME_COUNT));
            currentFrameIndex = targetIndex;

            const readyIndex = findNearestLoadedFrame(targetIndex);
            if (readyIndex !== -1 && readyIndex !== drawnFrameIndex) {
                renderFrame(readyIndex);
            }
        }

        // Subtle desktop-only parallax (disabled on mobile/tablet to prevent overlap/jank)
        if (!prefersReducedMotion && window.innerWidth > 1024 && parallaxWrappers.length > 0) {
            parallaxWrappers.forEach((wrapper) => {
                const speed = parseFloat(wrapper.getAttribute("data-parallax-speed")) || 0.04;
                const yPos = Math.max(-45, Math.min(45, -(scrollY * speed)));
                wrapper.style.transform = `translate3d(0, ${yPos}px, 0)`;
            });
        }
    }

    window.addEventListener("scroll", () => {
        if (!scrollTicking) {
            scrollTicking = true;
            requestAnimationFrame(handleScrollFrame);
        }
    }, { passive: true });

    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            syncCanvasSize();
            const readyIndex = findNearestLoadedFrame(currentFrameIndex);
            if (readyIndex !== -1) {
                renderFrame(readyIndex);
            }
            if (window.innerWidth <= 1024) {
                parallaxWrappers.forEach((w) => { w.style.transform = ""; });
            }
            if (window.innerWidth > 1024) {
                closeMobileMenu();
            }
            updateCarouselDots();
        }, 120);
    }, { passive: true });

    // ==========================================
    // 3. MOBILE / TABLET HAMBURGER NAVIGATION
    // ==========================================
    const mobileMenuToggle = document.getElementById("mobileMenuToggle");
    const mobileDrawer = document.getElementById("mobileDrawer");

    function closeMobileMenu() {
        if (!mobileDrawer || !mobileMenuToggle) return;
        mobileDrawer.classList.remove("open");
        mobileDrawer.setAttribute("aria-hidden", "true");
        mobileMenuToggle.setAttribute("aria-expanded", "false");
        mobileMenuToggle.innerHTML = '<svg class="ico"><use href="#i-menu"/></svg>';
    }

    if (mobileMenuToggle && mobileDrawer) {
        mobileMenuToggle.addEventListener("click", () => {
            const isOpen = mobileDrawer.classList.toggle("open");
            mobileDrawer.setAttribute("aria-hidden", String(!isOpen));
            mobileMenuToggle.setAttribute("aria-expanded", String(isOpen));
            mobileMenuToggle.innerHTML = isOpen
                ? '<svg class="ico"><use href="#i-x"/></svg>'
                : '<svg class="ico"><use href="#i-menu"/></svg>';
        });

        mobileDrawer.querySelectorAll("a").forEach((link) => {
            link.addEventListener("click", () => {
                closeMobileMenu();
            });
        });
    }

    // ==========================================
    // 4. MODAL HELPERS & ESCAPE HANDLING
    // ==========================================
    function syncBodyScrollLock() {
        const anyActive = document.querySelector(".modal-overlay.active, .fullscreen-modal.active");
        document.body.classList.toggle("modal-open", Boolean(anyActive));
    }

    function openModal(modal) {
        if (!modal) return;
        if (typeof pauseHomeShowreel === "function") pauseHomeShowreel();
        modal.classList.add("active");
        modal.setAttribute("aria-hidden", "false");
        syncBodyScrollLock();
    }

    function closeModal(modal) {
        if (!modal) return;
        modal.classList.remove("active");
        modal.setAttribute("aria-hidden", "true");
        syncBodyScrollLock();
    }

    // ==========================================
    // 5. LIGHTWEIGHT REVEAL OBSERVER & STATS
    // ==========================================
    const revealItems = document.querySelectorAll(".reveal-item");
    if ("IntersectionObserver" in window && !prefersReducedMotion) {
        const revealObserver = new IntersectionObserver((entries, obs) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-visible");
                    obs.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });

        revealItems.forEach((el) => revealObserver.observe(el));

        // Safety fallback so nothing ever remains hidden
        setTimeout(() => {
            revealItems.forEach((el) => el.classList.add("is-visible"));
        }, 1600);
    } else {
        revealItems.forEach((el) => el.classList.add("is-visible"));
    }

    // Trust Stats Counter Animation
    const statNumbers = document.querySelectorAll(".stat-number");
    if (statNumbers.length > 0 && "IntersectionObserver" in window) {
        const statsObserver = new IntersectionObserver((entries, obs) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    const el = entry.target;
                    const target = Number(el.getAttribute("data-target")) || 0;
                    if (prefersReducedMotion) {
                        el.textContent = String(target);
                        obs.unobserve(el);
                        return;
                    }
                    const start = performance.now();
                    const duration = 1100;

                    function tick(now) {
                        const progress = Math.min(1, (now - start) / duration);
                        const eased = 1 - Math.pow(1 - progress, 3);
                        el.textContent = String(Math.round(target * eased));
                        if (progress < 1) {
                            requestAnimationFrame(tick);
                        }
                    }
                    requestAnimationFrame(tick);
                    obs.unobserve(el);
                }
            });
        }, { threshold: 0.35 });

        statNumbers.forEach((stat) => statsObserver.observe(stat));
    }

    // ==========================================
    // 6. CONTACT, BOOKING & KNOW MORE MODALS
    // ==========================================
    const contactModal = document.getElementById("contactModal");
    const closeContactModal = document.getElementById("closeContactModal");
    document.querySelectorAll(".contact-us-btn, .contact-us-trigger").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            openModal(contactModal);
        });
    });
    if (closeContactModal) {
        closeContactModal.addEventListener("click", () => closeModal(contactModal));
    }

    const bookCallModal = document.getElementById("bookCallModal");
    const closeBookModal = document.getElementById("closeBookModal");
    document.querySelectorAll(".book-call-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            closeMobileMenu();
            openModal(bookCallModal);
        });
    });
    if (closeBookModal) {
        closeBookModal.addEventListener("click", () => closeModal(bookCallModal));
    }

    // Book A Call date constraints & WhatsApp integration
    const bookDate = document.getElementById("bookDate");
    if (bookDate) {
        const today = new Date().toISOString().split("T")[0];
        bookDate.setAttribute("min", today);
        bookDate.addEventListener("input", function () {
            if (!this.value) return;
            const day = new Date(this.value).getUTCDay();
            if (day === 0) {
                this.value = "";
                alert("We are closed on Sundays. Please select another day.");
            }
        });
    }

    const whatsappBtn = document.getElementById("bookViaWhatsappBtn");
    if (whatsappBtn) {
        whatsappBtn.addEventListener("click", () => {
            const form = document.getElementById("bookingForm");
            if (!form || !form.checkValidity()) {
                if (form) form.reportValidity();
                return;
            }
            const formData = new FormData(form);
            const msg =
                `*New Call Booking Request*%0A%0A` +
                `*Name:* ${encodeURIComponent(formData.get("Name") || "")}%0A` +
                `*Email:* ${encodeURIComponent(formData.get("Email") || "")}%0A` +
                `*Phone:* ${encodeURIComponent(formData.get("Phone") || "")}%0A` +
                `*Company:* ${encodeURIComponent(formData.get("Company") || "N/A")}%0A` +
                `*Service:* ${encodeURIComponent(formData.get("Service") || "")}%0A` +
                `*Budget:* ${encodeURIComponent(formData.get("Budget") || "")}%0A` +
                `*Date:* ${encodeURIComponent(formData.get("Date") || "")}%0A` +
                `*Time:* ${encodeURIComponent(formData.get("Time") || "")}%0A` +
                `*Details:* ${encodeURIComponent(formData.get("Message") || "N/A")}`;

            window.open(`https://wa.me/919334727613?text=${msg}`, "_blank", "noopener,noreferrer");
        });
    }

    // Know More About Me Modal
    const knowMoreModal = document.getElementById("knowMoreModal");
    const closeKnowMoreModal = document.getElementById("closeKnowMoreModal");
    const fsBookCallBtn = document.getElementById("fsBookCallBtn");

    document.querySelectorAll(".know-more-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            openModal(knowMoreModal);
        });
    });

    if (closeKnowMoreModal) {
        closeKnowMoreModal.addEventListener("click", () => closeModal(knowMoreModal));
    }

    if (fsBookCallBtn && bookCallModal) {
        fsBookCallBtn.addEventListener("click", () => {
            closeModal(knowMoreModal);
            setTimeout(() => openModal(bookCallModal), 220);
        });
    }

    if (knowMoreModal) {
        const modalScrollTargets = knowMoreModal.querySelectorAll(".scroll-reveal");
        if ("IntersectionObserver" in window && !prefersReducedMotion) {
            const modalObserver = new IntersectionObserver((entries, obs) => {
                entries.forEach((entry) => {
                    if (!entry.isIntersecting) return;
                    entry.target.classList.add("is-visible");
                    if (entry.target.classList.contains("fs-stat")) {
                        const counterEl = entry.target.querySelector(".counter");
                        if (counterEl && !counterEl.classList.contains("counted")) {
                            counterEl.classList.add("counted");
                            const target = Number(counterEl.getAttribute("data-target")) || 100;
                            counterEl.textContent = String(target);
                        }
                    }
                    obs.unobserve(entry.target);
                });
            }, { root: knowMoreModal, threshold: 0.12 });

            modalScrollTargets.forEach((el) => modalObserver.observe(el));
        } else {
            modalScrollTargets.forEach((el) => el.classList.add("is-visible"));
        }
    }

    // ==========================================
    // 6B. HOMEPAGE SERVICES SHOWREEL PLAYER
    // ==========================================
    const homeShowreelVideo = document.getElementById("homeShowreelVideo");
    const showreelPlayOverlay = document.getElementById("showreelPlayOverlay");
    const playShowreelCta = document.getElementById("playShowreelCta");
    const heroWatchShowreelBtn = document.getElementById("heroWatchShowreelBtn");
    const isLocalHostEnv = window.location.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);

    function ensureShowreelSrc() {
        if (!homeShowreelVideo || homeShowreelVideo.getAttribute("src")) return;
        const chosen = (isLocalHostEnv && !isNativeApp)
            ? homeShowreelVideo.getAttribute("data-local-src")
            : homeShowreelVideo.getAttribute("data-live-src");
        if (chosen) {
            homeShowreelVideo.setAttribute("src", chosen);
        }
    }

    function pauseHomeShowreel() {
        if (homeShowreelVideo && !homeShowreelVideo.paused) {
            homeShowreelVideo.pause();
        }
    }

    function toggleHomeShowreel(forcePlay = false) {
        if (!homeShowreelVideo) return;
        ensureShowreelSrc();
        homeShowreelVideo.controls = true;

        if (forcePlay || homeShowreelVideo.paused) {
            const p = homeShowreelVideo.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
        } else {
            homeShowreelVideo.pause();
        }
    }

    if (homeShowreelVideo) {
        homeShowreelVideo.addEventListener("play", () => {
            if (showreelPlayOverlay) showreelPlayOverlay.classList.add("is-hidden");
            if (playShowreelCta) playShowreelCta.innerHTML = 'Pause Showreel <svg class="ico"><use href="#i-play"/></svg>';
        });
        homeShowreelVideo.addEventListener("pause", () => {
            if (showreelPlayOverlay && homeShowreelVideo.currentTime === 0) {
                showreelPlayOverlay.classList.remove("is-hidden");
            }
            if (playShowreelCta) playShowreelCta.innerHTML = 'Watch Showreel <svg class="ico"><use href="#i-play"/></svg>';
        });
        homeShowreelVideo.addEventListener("ended", () => {
            if (showreelPlayOverlay) showreelPlayOverlay.classList.remove("is-hidden");
            if (playShowreelCta) playShowreelCta.innerHTML = 'Replay Showreel <svg class="ico"><use href="#i-play"/></svg>';
        });
    }

    if (showreelPlayOverlay) {
        showreelPlayOverlay.addEventListener("click", () => toggleHomeShowreel(true));
    }

    if (playShowreelCta) {
        playShowreelCta.addEventListener("click", () => toggleHomeShowreel(false));
    }

    if (heroWatchShowreelBtn) {
        heroWatchShowreelBtn.addEventListener("click", (e) => {
            const section = document.getElementById("showreel");
            if (!section) return;
            e.preventDefault();
            const headerOffset = siteHeader ? siteHeader.offsetHeight + 12 : 76;
            const offsetTop = section.getBoundingClientRect().top + window.scrollY - headerOffset;
            window.scrollTo({
                top: Math.max(0, offsetTop),
                behavior: prefersReducedMotion ? "auto" : "smooth"
            });
            setTimeout(() => toggleHomeShowreel(true), 350);
        });
    }

    // ==========================================
    // 7. GRAPHIC DESIGNING GALLERY & PANZOOM
    // ==========================================
    const graphicItems = [
        { src: "assets/posters/sm-1.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-2.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-3.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-4.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-5.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-6.jpg", category: "Posters", type: "poster" },
        { src: "assets/posters/sm-7.jpg", category: "Posters", type: "poster" },
        { src: "assets/thumbnails/yt-9.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-10.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-11.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-7.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-8.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-6.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-1.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-2.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-3.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-4.jpg", category: "YouTube Thumbnails", type: "thumb" },
        { src: "assets/thumbnails/yt-5.jpg", category: "YouTube Thumbnails", type: "thumb" }
    ];

    const galleriesData = {
        "sm-design-card": {
            title: "Graphic Designing",
            desc: "Social media posters, campaign creatives, and high-CTR YouTube thumbnails.",
            items: graphicItems
        }
    };

    let currentGalleryKey = "sm-design-card";
    let activeGalleryFilter = "All";
    let filteredGalleryItems = graphicItems.slice();
    let currentGalleryIndex = 0;
    let panzoomInstance = null;

    const thumbnailGalleryModal = document.getElementById("thumbnailGalleryModal");
    const closeGalleryModal = document.getElementById("closeGalleryModal");
    const galleryFilterPills = document.getElementById("galleryFilterPills");
    const galleryGrid = document.getElementById("galleryGrid");
    const galleryDynamicTitle = document.getElementById("galleryDynamicTitle");
    const galleryDynamicDesc = document.getElementById("galleryDynamicDesc");

    const galleryViewerModal = document.getElementById("galleryViewerModal");
    const closeViewerModal = document.getElementById("closeViewerModal");
    const viewerImage = document.getElementById("viewerImage");
    const preloadImage = document.getElementById("preloadImage");
    const viewerCurrent = document.getElementById("viewerCurrent");
    const viewerTotal = document.getElementById("viewerTotal");
    const viewerPrevBtn = document.getElementById("viewerPrevBtn");
    const viewerNextBtn = document.getElementById("viewerNextBtn");

    const LIVE_SITE_ORIGIN = "https://vivekvisuals.netlify.app/";
    const canFallbackToLive = isNativeApp || isLocalHostEnv;

    function resolveLiveFallbackUrl(rawSrc) {
        if (!rawSrc || /^https?:\/\//i.test(rawSrc)) return "";
        return LIVE_SITE_ORIGIN + rawSrc.replace(/^\/+/, "");
    }

    function attachLiveImgFallback(imgEl, finalFallback) {
        if (!imgEl) return;
        imgEl.addEventListener("error", () => {
            const rawSrc = imgEl.getAttribute("src") || "";
            const liveUrl = canFallbackToLive ? resolveLiveFallbackUrl(rawSrc) : "";
            if (!imgEl.dataset.retriedLive && liveUrl) {
                imgEl.dataset.retriedLive = "1";
                imgEl.src = liveUrl;
                return;
            }
            if (finalFallback && !imgEl.dataset.usedFallback) {
                imgEl.dataset.usedFallback = "1";
                imgEl.src = finalFallback;
            }
        });
    }

    function closeViewer() {
        closeModal(galleryViewerModal);
        if (panzoomInstance) {
            panzoomInstance.dispose();
            panzoomInstance = null;
        }
        if (viewerImage) {
            viewerImage.style.transform = "";
            viewerImage.removeAttribute("src");
        }
    }

    let panzoomLoading = false;
    function initPanzoomOnViewer() {
        if (!viewerImage || !galleryViewerModal || !galleryViewerModal.classList.contains("active")) return;
        if (typeof panzoom !== "undefined") {
            if (panzoomInstance) panzoomInstance.dispose();
            viewerImage.style.transform = "";
            panzoomInstance = panzoom(viewerImage, {
                maxZoom: 5,
                minZoom: 1,
                bounds: true,
                boundsPadding: 0.1
            });
            return;
        }
        if (panzoomLoading) return;
        panzoomLoading = true;
        const s = document.createElement("script");
        s.src = "https://unpkg.com/panzoom@9.4.0/dist/panzoom.min.js";
        s.async = true;
        s.onload = () => initPanzoomOnViewer();
        document.head.appendChild(s);
    }

    function openViewer(index) {
        if (!viewerImage || filteredGalleryItems.length === 0) return;
        currentGalleryIndex = ((index % filteredGalleryItems.length) + filteredGalleryItems.length) % filteredGalleryItems.length;
        if (panzoomInstance) {
            panzoomInstance.dispose();
            panzoomInstance = null;
        }
        viewerImage.style.transform = "";
        viewerImage.style.opacity = "0";
        viewerCurrent.textContent = String(currentGalleryIndex + 1);
        viewerTotal.textContent = String(filteredGalleryItems.length);
        openModal(galleryViewerModal);

        const reveal = () => {
            viewerImage.onload = null;
            viewerImage.style.opacity = "1";
            initPanzoomOnViewer();
        };

        viewerImage.onload = reveal;
        viewerImage.onerror = () => {
            const rawSrc = viewerImage.getAttribute("src") || "";
            const liveUrl = canFallbackToLive ? resolveLiveFallbackUrl(rawSrc) : "";
            if (!viewerImage.dataset.retriedLive && liveUrl) {
                viewerImage.dataset.retriedLive = "1";
                viewerImage.src = liveUrl;
                return;
            }
            reveal();
        };
        delete viewerImage.dataset.retriedLive;

        const targetItem = filteredGalleryItems[currentGalleryIndex];
        const matchingGridImg = galleryGrid ? galleryGrid.querySelector(`.gallery-item[data-index="${currentGalleryIndex}"] img`) : null;
        const alreadyWorkingSrc = matchingGridImg && matchingGridImg.complete && matchingGridImg.naturalWidth > 0
            ? (matchingGridImg.currentSrc || matchingGridImg.getAttribute("src"))
            : "";
        const chosenSrc = alreadyWorkingSrc || targetItem.resolvedSrc || targetItem.src;

        viewerImage.src = chosenSrc;
        if (viewerImage.complete && viewerImage.naturalWidth > 0) {
            reveal();
        }

        if (preloadImage) {
            const nextIdx = (currentGalleryIndex + 1) % filteredGalleryItems.length;
            const nextItem = filteredGalleryItems[nextIdx];
            preloadImage.onerror = () => {
                const liveNext = canFallbackToLive ? resolveLiveFallbackUrl(nextItem.src) : "";
                if (!preloadImage.dataset.retriedLive && liveNext) {
                    preloadImage.dataset.retriedLive = "1";
                    preloadImage.src = liveNext;
                }
            };
            delete preloadImage.dataset.retriedLive;
            preloadImage.src = nextItem.resolvedSrc || nextItem.src;
        }
    }

    function renderGalleryFilterPills(items) {
        if (!galleryFilterPills) return;
        const cats = ["All", ...new Set(items.map((it) => it.category))];
        galleryFilterPills.innerHTML = cats.map((cat) => `
            <button type="button" class="video-filter-pill ${cat === activeGalleryFilter ? "active" : ""}" data-gcat="${cat}">${cat}</button>
        `).join("");

        galleryFilterPills.querySelectorAll(".video-filter-pill").forEach((btn) => {
            btn.addEventListener("click", () => {
                activeGalleryFilter = btn.getAttribute("data-gcat") || "All";
                renderGalleryFilterPills(items);
                renderGalleryGrid(items);
            });
        });
    }

    function renderGalleryGrid(items) {
        if (!galleryGrid) return;
        filteredGalleryItems = activeGalleryFilter === "All"
            ? items.slice()
            : items.filter((it) => it.category === activeGalleryFilter);

        viewerTotal.textContent = String(filteredGalleryItems.length);

        galleryGrid.innerHTML = filteredGalleryItems.map((it, index) => `
            <div class="gallery-item gallery-item--${it.type}" data-index="${index}" role="button" tabindex="0">
                <img src="${it.src}" alt="${it.category} ${index + 1}" decoding="async">
                <div class="gallery-item-overlay">
                    <svg class="ico"><use href="#i-zoom"/></svg> View Full
                </div>
            </div>
        `).join("");

        galleryGrid.querySelectorAll(".gallery-item").forEach((item) => {
            const imgEl = item.querySelector("img");
            attachLiveImgFallback(imgEl, null);
            const openItem = () => {
                currentGalleryIndex = parseInt(item.getAttribute("data-index"), 10) || 0;
                openViewer(currentGalleryIndex);
            };
            item.addEventListener("click", openItem);
            item.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openItem();
                }
            });
        });
    }

    function openGallery(key) {
        currentGalleryKey = key;
        const data = galleriesData[key];
        if (!data || !galleryGrid) return;

        activeGalleryFilter = "All";
        galleryDynamicTitle.textContent = data.title;
        galleryDynamicDesc.textContent = data.desc;

        renderGalleryFilterPills(data.items);
        renderGalleryGrid(data.items);
        openModal(thumbnailGalleryModal);
    }

    /** Initialize auto-rotating crossfade preview and background image preloading for a gallery card. */
    function initAutoPreviewCard({ cardId, slideAId, slideBId, dotsId, badgeId, unitLabel, previewImages, preloadImages, intervalMs }) {
        const card = document.getElementById(cardId);
        const slideA = document.getElementById(slideAId);
        const slideB = document.getElementById(slideBId);
        const dots = document.getElementById(dotsId);
        const badge = document.getElementById(badgeId);

        if (!card || !slideA || !slideB || !previewImages || previewImages.length === 0) return;

        if (badge) {
            badge.textContent = `${(preloadImages || previewImages).length} ${unitLabel}`;
        }
        if (dots) {
            dots.innerHTML = previewImages.map((_, i) => `<span class="yt-preview-dot${i === 0 ? " active" : ""}"></span>`).join("");
        }

        const preloadSet = () => {
            (preloadImages || previewImages).forEach((src) => {
                const img = new Image();
                img.decoding = "async";
                img.src = src;
            });
        };
        if (document.readyState === "complete") {
            preloadSet();
        } else {
            window.addEventListener("load", preloadSet, { once: true });
        }

        if (prefersReducedMotion || previewImages.length <= 1) return;

        let activeIdx = 0;
        let showingA = true;
        let paused = false;
        let visible = true;

        const advanceSlide = () => {
            if (paused || !visible || document.body.classList.contains("modal-open")) return;
            activeIdx = (activeIdx + 1) % previewImages.length;
            const incoming = showingA ? slideB : slideA;
            const outgoing = showingA ? slideA : slideB;

            const commitSwap = () => {
                incoming.classList.add("is-active");
                outgoing.classList.remove("is-active");
                showingA = !showingA;
                if (dots) {
                    Array.from(dots.children).forEach((d, i) => {
                        d.classList.toggle("active", i === activeIdx);
                    });
                }
            };

            if (incoming.getAttribute("src") !== previewImages[activeIdx]) {
                incoming.onload = commitSwap;
                incoming.src = previewImages[activeIdx];
                if (incoming.complete && incoming.naturalWidth > 0) {
                    incoming.onload = null;
                    commitSwap();
                }
            } else {
                commitSwap();
            }
        };

        card.addEventListener("mouseenter", () => { paused = true; });
        card.addEventListener("mouseleave", () => { paused = false; });

        if ("IntersectionObserver" in window) {
            const visObs = new IntersectionObserver((entries) => {
                entries.forEach((en) => { visible = en.isIntersecting; });
            }, { threshold: 0.1 });
            visObs.observe(card);
        }

        setInterval(advanceSlide, intervalMs);
    }

    initAutoPreviewCard({
        cardId: "sm-design-card",
        slideAId: "smSlideA",
        slideBId: "smSlideB",
        dotsId: "smPreviewDots",
        badgeId: "smPosterCountBadge",
        unitLabel: "Designs",
        previewImages: graphicItems.filter((it) => it.type === "poster").map((it) => it.src),
        preloadImages: graphicItems.map((it) => it.src),
        intervalMs: 2500
    });

    if (galleryGrid) {
        Object.keys(galleriesData).forEach((key) => {
            const card = document.getElementById(key);
            if (!card) return;
            const trigger = (e) => {
                e.preventDefault();
                e.stopPropagation();
                openGallery(key);
            };
            card.addEventListener("click", trigger);
            card.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") trigger(e);
            });
        });
    }

    if (closeGalleryModal) {
        closeGalleryModal.addEventListener("click", () => closeModal(thumbnailGalleryModal));
    }

    const nextImage = () => {
        if (filteredGalleryItems.length === 0) return;
        openViewer(currentGalleryIndex + 1);
    };

    const prevImage = () => {
        if (filteredGalleryItems.length === 0) return;
        openViewer(currentGalleryIndex - 1);
    };

    if (viewerNextBtn) viewerNextBtn.addEventListener("click", (e) => { e.stopPropagation(); nextImage(); });
    if (viewerPrevBtn) viewerPrevBtn.addEventListener("click", (e) => { e.stopPropagation(); prevImage(); });
    if (closeViewerModal) closeViewerModal.addEventListener("click", closeViewer);

    if (galleryViewerModal) {
        let touchstartX = 0;
        galleryViewerModal.addEventListener("touchstart", (e) => {
            if (e.touches.length === 1) touchstartX = e.changedTouches[0].screenX;
        }, { passive: true });

        galleryViewerModal.addEventListener("touchend", (e) => {
            if (e.changedTouches.length !== 1) return;
            const touchendX = e.changedTouches[0].screenX;
            let isZoomed = false;
            if (panzoomInstance && panzoomInstance.getTransform().scale > 1.05) {
                isZoomed = true;
            }
            if (!isZoomed) {
                if (touchendX < touchstartX - 50) nextImage();
                if (touchendX > touchstartX + 50) prevImage();
            }
        }, { passive: true });
    }

    // ==========================================
    // 8. MULTI-VIDEO GALLERY & ZERO-LAG PLAYER
    // ==========================================
    const videoEditingCard = document.getElementById("video-editing-card");
    const videoCountBadge = document.getElementById("videoCountBadge");
    const videoGalleryModal = document.getElementById("videoGalleryModal");
    const closeVideoGalleryModal = document.getElementById("closeVideoGalleryModal");
    const videoFilterPills = document.getElementById("videoFilterPills");
    const videoGalleryGrid = document.getElementById("videoGalleryGrid");
    const straightReelViewport = document.getElementById("straightReelViewport");
    const straightReelTrack = document.getElementById("straightReelTrack");
    const homeVideoTotalCount = document.getElementById("homeVideoTotalCount");
    const openVideoVaultBtn = document.getElementById("openVideoVaultBtn");

    const videoStandaloneModal = document.getElementById("videoStandaloneModal");
    const closeVideoModal = document.getElementById("closeVideoModal");
    const standaloneVideoPlayer = document.getElementById("standaloneVideoPlayer");
    const videoEmbedFrame = document.getElementById("videoEmbedFrame");
    const standaloneIframePlayer = document.getElementById("standaloneIframePlayer");
    const videoPlayerCounter = document.getElementById("videoPlayerCounter");
    const videoPrevBtn = document.getElementById("videoPrevBtn");
    const videoNextBtn = document.getElementById("videoNextBtn");
    const videoMetaCat = document.getElementById("videoMetaCat");
    const videoMetaTitle = document.getElementById("videoMetaTitle");
    const videoMetaDesc = document.getElementById("videoMetaDesc");

    const isLocalEnv = window.location.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
    const useRemoteVideo = !isLocalEnv || isNativeApp;

    function getEffectiveVideoUrl(item) {
        if (useRemoteVideo && item.liveUrl) return item.liveUrl;
        const rawUrl = String(item.videoUrl || item.liveUrl || "");
        if (isNativeApp && rawUrl && !/^https?:\/\//i.test(rawUrl) && !/^assets\/videos\//i.test(rawUrl)) {
            return `https://vivekvisuals.netlify.app/${rawUrl.replace(/^\/+/, "")}`;
        }
        return rawUrl;
    }

    const allConfiguredVideos = Array.isArray(window.VIVEK_VIDEOS) && window.VIVEK_VIDEOS.length > 0
        ? window.VIVEK_VIDEOS
        : [{
            title: "Taal Se Taal Mila — Motion & Song Edit",
            category: "Motion & Song Edit",
            duration: "Animated Edit",
            videoUrl: "song%20taal%20se%20taal%20mila%20animated%20by%20me.mp4",
            thumbnail: "assets/video-poster.jpg",
            description: "Rhythm-synced song visualization and motion graphics."
        }];

    // On live web or Android app bundle, skip unbundled assets/videos/*.mp4 items without a liveUrl
    const rawVideos = !useRemoteVideo
        ? allConfiguredVideos
        : allConfiguredVideos.filter((v) => Boolean(v.liveUrl) || !/^assets\/videos\//i.test(String(v.videoUrl || "")));

    let activeVideoCategory = "All";
    let filteredVideos = rawVideos.slice();
    let currentVideoIndex = 0;

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function extractYouTubeId(url) {
        const patterns = [
            /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
            /[?&]v=([a-zA-Z0-9_-]{11})/
        ];
        for (const p of patterns) {
            const m = String(url).match(p);
            if (m && m[1]) return m[1];
        }
        return null;
    }

    function parseVideoSource(url) {
        const cleanUrl = String(url || "").trim();
        const ytId = extractYouTubeId(cleanUrl);
        if (ytId) {
            return {
                type: "iframe",
                embedUrl: `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0&modestbranding=1`,
                autoThumb: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
            };
        }
        const vimeoMatch = cleanUrl.match(/vimeo\.com\/(?:video\/)?(\d+)/);
        if (vimeoMatch && vimeoMatch[1]) {
            return {
                type: "iframe",
                embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`,
                autoThumb: "assets/video-poster.jpg"
            };
        }
        const driveMatch = cleanUrl.match(/drive\.google\.com\/file\/d\/([^/]+)/);
        if (driveMatch && driveMatch[1]) {
            return {
                type: "iframe",
                embedUrl: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
                autoThumb: "assets/video-poster.jpg"
            };
        }
        return {
            type: "mp4",
            src: cleanUrl,
            autoThumb: "assets/video-poster.jpg"
        };
    }

    function resolveVideoThumb(item) {
        const parsed = parseVideoSource(getEffectiveVideoUrl(item));
        if (!item.thumbnail || item.thumbnail === "auto") {
            return parsed.autoThumb;
        }
        return item.thumbnail;
    }

    if (videoCountBadge) {
        videoCountBadge.textContent = rawVideos.length === 1 ? "1 Video" : `${rawVideos.length} Videos`;
    }
    if (homeVideoTotalCount) {
        homeVideoTotalCount.textContent = String(rawVideos.length);
    }

    // Curated Flagship 10 Edits: #8, #11, #9, #16, #20, #25, #31, #22, #26, #28
    const curatedSpecs = [
        { needle: "full-total-bairan-song", title: "Bairan — Music Recreation", subtitle: "2:16 • Visual Storytelling" },
        { needle: "rat-race_-final", title: "Rat Race — Documentary", subtitle: "1:18 • Sound & Pacing" },
        { needle: "dagabaaz-re-final", title: "Dagabaaz Re — Motion Edit", subtitle: "0:44 • Rhythm & Cut" },
        { needle: "hitler-ace-with-vivek", title: "Hitler — Documentary Edit", subtitle: "1:10 • BGM & SFX Design" },
        { needle: "speed-ramp-vivek", title: "Dynamic Speed Ramp", subtitle: "0:11 • Velocity Control" },
        { needle: "dhurandhar-recreate", title: "Dhurandhar — Recreation", subtitle: "0:03 • Visual Recreate" },
        { needle: "hireflex-sound", title: "HireFlex — Motion Graphics", subtitle: "0:17 • Talking Head Reel" },
        { needle: "anirudh-song-cigratte", title: "Cinematic Trailer Edit", subtitle: "0:49 • Dramatic Grade" },
        { needle: "clientttt-charles", title: "Charles — Client Commercial", subtitle: "1:00 • Brand Cut" },
        { needle: "stve-jobss", title: "Steve Jobs — Apple 3D Documentary", subtitle: "0:28 • 3D Motion & SFX" }
    ];

    function buildCuratedShowcaseList() {
        const picked = [];
        const usedIndices = new Set();
        curatedSpecs.forEach((spec) => {
            const matchIdx = rawVideos.findIndex((v) => String(v.videoUrl || "").toLowerCase().includes(spec.needle.toLowerCase()));
            if (matchIdx !== -1) {
                usedIndices.add(matchIdx);
                picked.push({
                    rawIndex: matchIdx,
                    item: rawVideos[matchIdx],
                    displayTitle: spec.title,
                    displayMeta: spec.subtitle
                });
            }
        });
        // Fallback if less than 8 configured
        if (picked.length === 0) {
            rawVideos.slice(0, 10).forEach((item, idx) => {
                picked.push({
                    rawIndex: idx,
                    item,
                    displayTitle: item.title,
                    displayMeta: [item.duration, item.category].filter(Boolean).join(" • ")
                });
            });
        }
        return picked;
    }

    function createStraightCardHtml(entry, idx, isClone) {
        const thumb = resolveVideoThumb(entry.item);
        const numLabel = String(idx + 1).padStart(2, "0");
        const durText = entry.item.duration || "";
        return `
            <article class="straight-reel-card" data-cf-idx="${idx}" role="button" tabindex="${isClone ? "-1" : "0"}" aria-label="Play ${escapeHtml(entry.displayTitle)}">
                <div class="straight-thumb-frame">
                    <img src="${escapeHtml(thumb)}" alt="${escapeHtml(entry.displayTitle)}" loading="${!isClone && idx < 4 ? "eager" : "lazy"}" decoding="async">
                    <span class="straight-play-glass" aria-hidden="true"><svg class="ico"><use href="#i-play"/></svg></span>
                </div>
                <div class="straight-card-meta">
                    <div class="straight-card-left">
                        <span class="straight-card-num">${numLabel}</span>
                        <h4 class="straight-card-title">${escapeHtml(entry.displayTitle)}</h4>
                    </div>
                    ${durText ? `<span class="straight-card-dur">${escapeHtml(durText)}</span>` : ""}
                </div>
            </article>
        `;
    }

    function initHomeStraightCarousel() {
        if (!straightReelTrack || !straightReelViewport) return;
        const showcaseList = buildCuratedShowcaseList();
        const total = showcaseList.length;
        if (total === 0) return;

        const primaryHtml = showcaseList.map((entry, idx) => createStraightCardHtml(entry, idx, false)).join("");
        const cloneHtml = showcaseList.map((entry, idx) => createStraightCardHtml(entry, idx, true)).join("");

        straightReelTrack.innerHTML =
            `<div class="straight-reel-group">${primaryHtml}</div>` +
            `<div class="straight-reel-group" aria-hidden="true">${cloneHtml}</div>`;

        straightReelTrack.querySelectorAll("img").forEach((imgEl) => attachLiveImgFallback(imgEl, "assets/video-poster.jpg"));

        const handleCardTrigger = (card) => {
            const idx = parseInt(card.getAttribute("data-cf-idx"), 10);
            if (Number.isNaN(idx) || !showcaseList[idx]) return;
            activeVideoCategory = "All";
            filteredVideos = showcaseList.map((e) => e.item);
            playVideoAtIndex(idx);
        };

        straightReelViewport.addEventListener("click", (e) => {
            const card = e.target.closest(".straight-reel-card");
            if (card) handleCardTrigger(card);
        });

        straightReelViewport.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            const card = e.target.closest(".straight-reel-card");
            if (card) {
                e.preventDefault();
                handleCardTrigger(card);
            }
        });
    }

    initHomeStraightCarousel();

    function renderVideoFilterPills() {
        if (!videoFilterPills) return;
        const categories = ["All", ...new Set(rawVideos.map((v) => v.category).filter(Boolean))];
        if (categories.length <= 2) {
            videoFilterPills.style.display = "none";
            return;
        }
        videoFilterPills.style.display = "flex";
        videoFilterPills.innerHTML = categories.map((cat) => `
            <button type="button" class="video-filter-pill ${cat === activeVideoCategory ? "active" : ""}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
        `).join("");

        videoFilterPills.querySelectorAll(".video-filter-pill").forEach((btn) => {
            btn.addEventListener("click", () => {
                activeVideoCategory = btn.getAttribute("data-cat") || "All";
                renderVideoFilterPills();
                renderVideoGallery();
            });
        });
    }

    function renderVideoGallery() {
        if (!videoGalleryGrid) return;
        filteredVideos = activeVideoCategory === "All"
            ? rawVideos.slice()
            : rawVideos.filter((v) => v.category === activeVideoCategory);

        videoGalleryGrid.innerHTML = filteredVideos.map((item, idx) => {
            const thumb = resolveVideoThumb(item);
            const durHtml = item.duration ? `<span class="video-duration-pill">${escapeHtml(item.duration)}</span>` : "";
            return `
                <article class="video-card-item cinematic-reveal" style="animation-delay: ${(idx % 3) * 0.06}s" data-vindex="${idx}" role="button" tabindex="0">
                    <div class="video-thumb-wrap">
                        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async">
                        <div class="video-play-overlay"><svg class="ico ico-xl"><use href="#i-play"/></svg></div>
                        ${durHtml}
                    </div>
                    <div class="video-card-body">
                        <span class="video-card-cat">${escapeHtml(item.category || "Video Edit")}</span>
                        <h3 class="video-card-title">${escapeHtml(item.title)}</h3>
                        ${item.description ? `<p class="video-card-desc">${escapeHtml(item.description)}</p>` : ""}
                    </div>
                </article>
            `;
        }).join("");

        videoGalleryGrid.querySelectorAll(".video-card-item").forEach((card) => {
            attachLiveImgFallback(card.querySelector("img"), "assets/video-poster.jpg");
            const openIdx = () => {
                const idx = parseInt(card.getAttribute("data-vindex"), 10) || 0;
                playVideoAtIndex(idx);
            };
            card.addEventListener("click", openIdx);
            card.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openIdx();
                }
            });
        });
    }

    function resetMediaPlayback() {
        if (standaloneVideoPlayer) {
            standaloneVideoPlayer.pause();
            standaloneVideoPlayer.removeAttribute("src");
            standaloneVideoPlayer.load();
            standaloneVideoPlayer.style.display = "none";
        }
        if (standaloneIframePlayer) {
            standaloneIframePlayer.src = "";
        }
        if (videoEmbedFrame) {
            videoEmbedFrame.style.display = "none";
        }
    }

    function playVideoAtIndex(index) {
        if (!videoStandaloneModal || filteredVideos.length === 0) return;
        currentVideoIndex = Math.max(0, Math.min(filteredVideos.length - 1, index));
        const item = filteredVideos[currentVideoIndex];
        const parsed = parseVideoSource(getEffectiveVideoUrl(item));

        resetMediaPlayback();

        if (videoPlayerCounter) {
            videoPlayerCounter.textContent = `${currentVideoIndex + 1} / ${filteredVideos.length}`;
        }
        if (videoPrevBtn) videoPrevBtn.style.display = filteredVideos.length > 1 ? "flex" : "none";
        if (videoNextBtn) videoNextBtn.style.display = filteredVideos.length > 1 ? "flex" : "none";

        if (videoMetaCat) videoMetaCat.textContent = item.category || "Video Editing";
        if (videoMetaTitle) videoMetaTitle.textContent = item.title || "";
        if (videoMetaDesc) videoMetaDesc.textContent = item.description || "";

        if (parsed.type === "iframe" && videoEmbedFrame && standaloneIframePlayer) {
            videoEmbedFrame.style.display = "block";
            standaloneIframePlayer.src = parsed.embedUrl;
        } else if (standaloneVideoPlayer) {
            standaloneVideoPlayer.poster = resolveVideoThumb(item);
            standaloneVideoPlayer.src = parsed.src;
            standaloneVideoPlayer.style.display = "block";
            const playPromise = standaloneVideoPlayer.play();
            if (playPromise && typeof playPromise.catch === "function") {
                playPromise.catch(() => {});
            }
        }

        openModal(videoStandaloneModal);
    }

    function closeStandaloneVideo() {
        resetMediaPlayback();
        closeModal(videoStandaloneModal);
    }

    if (videoPrevBtn) {
        videoPrevBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const prevIdx = currentVideoIndex > 0 ? currentVideoIndex - 1 : filteredVideos.length - 1;
            playVideoAtIndex(prevIdx);
        });
    }

    if (videoNextBtn) {
        videoNextBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const nextIdx = currentVideoIndex < filteredVideos.length - 1 ? currentVideoIndex + 1 : 0;
            playVideoAtIndex(nextIdx);
        });
    }

    if (videoEditingCard) {
        const openVideoShowcase = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (videoGalleryModal && videoGalleryGrid) {
                activeVideoCategory = "All";
                renderVideoFilterPills();
                renderVideoGallery();
                openModal(videoGalleryModal);
            } else {
                playVideoAtIndex(0);
            }
        };
        videoEditingCard.addEventListener("click", openVideoShowcase);
        videoEditingCard.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") openVideoShowcase(e);
        });
        if (openVideoVaultBtn) {
            openVideoVaultBtn.addEventListener("click", openVideoShowcase);
        }
    }

    if (closeVideoGalleryModal) {
        closeVideoGalleryModal.addEventListener("click", () => closeModal(videoGalleryModal));
    }

    if (closeVideoModal) {
        closeVideoModal.addEventListener("click", closeStandaloneVideo);
    }

    // ==========================================
    // 9. HERO INTERACTIVE SHOWCASE MODAL
    // ==========================================
    const heroInteractiveCard = document.getElementById("heroInteractiveCard");
    const heroShowcaseModal = document.getElementById("heroShowcaseModal");
    const closeHeroShowcaseModal = document.getElementById("closeHeroShowcaseModal");

    if (heroInteractiveCard && heroShowcaseModal) {
        const openHeroShowcase = (e) => {
            e.preventDefault();
            e.stopPropagation();
            openModal(heroShowcaseModal);
        };
        heroInteractiveCard.addEventListener("click", openHeroShowcase);
        heroInteractiveCard.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") openHeroShowcase(e);
        });
    }

    if (closeHeroShowcaseModal) {
        closeHeroShowcaseModal.addEventListener("click", () => closeModal(heroShowcaseModal));
    }

    // ==========================================
    // 9B. ARENA CERTIFICATION LIGHTBOX
    // ==========================================
    const imageLightboxModal = document.getElementById("imageLightboxModal");
    const closeLightboxModal = document.getElementById("closeLightboxModal");
    const lightboxImage = document.getElementById("lightboxImage");
    const certFrameCard = document.getElementById("certFrameCard");
    const inspectCertBtn = document.getElementById("inspectCertBtn");

    function openCertLightbox(e) {
        if (e) e.preventDefault();
        if (!imageLightboxModal || !lightboxImage) return;
        lightboxImage.src = "assets/arena-certificate.jpg";
        lightboxImage.alt = "Arena Animation Certificate of Accomplishment - Vivek Kumar";
        openModal(imageLightboxModal);
    }

    if (certFrameCard) {
        certFrameCard.addEventListener("click", openCertLightbox);
        certFrameCard.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") openCertLightbox(e);
        });
    }

    if (inspectCertBtn) {
        inspectCertBtn.addEventListener("click", openCertLightbox);
    }

    if (closeLightboxModal) {
        closeLightboxModal.addEventListener("click", () => closeModal(imageLightboxModal));
    }

    // ==========================================
    // 10. TESTIMONIAL CAROUSEL & REVIEW MODAL
    // ==========================================
    const testimonialsTrack = document.getElementById("testimonialsTrack");
    const testimonialPrev = document.getElementById("testimonialPrev");
    const testimonialNext = document.getElementById("testimonialNext");
    const testimonialDots = document.getElementById("testimonialDots");
    const reviewCards = document.querySelectorAll(".premium-test-card");

    function getCarouselStep() {
        if (!testimonialsTrack || reviewCards.length === 0) return 360;
        const cardWidth = reviewCards[0].getBoundingClientRect().width;
        return cardWidth + 24;
    }

    function getVisibleCount() {
        if (window.innerWidth <= 640) return 1;
        if (window.innerWidth <= 1024) return 2;
        return 3;
    }

    function updateCarouselDots() {
        if (!testimonialsTrack || !testimonialDots || reviewCards.length === 0) return;
        const visible = getVisibleCount();
        const pageCount = Math.max(1, reviewCards.length - visible + 1);
        const step = getCarouselStep();
        const currentPage = Math.min(pageCount - 1, Math.max(0, Math.round(testimonialsTrack.scrollLeft / step)));

        if (testimonialDots.children.length !== pageCount) {
            testimonialDots.innerHTML = "";
            for (let i = 0; i < pageCount; i++) {
                const dot = document.createElement("button");
                dot.type = "button";
                dot.className = "dot" + (i === currentPage ? " active" : "");
                dot.setAttribute("aria-label", `Go to testimonial ${i + 1}`);
                dot.addEventListener("click", () => {
                    testimonialsTrack.scrollTo({ left: i * getCarouselStep(), behavior: "smooth" });
                });
                testimonialDots.appendChild(dot);
            }
        } else {
            Array.from(testimonialDots.children).forEach((dot, i) => {
                dot.classList.toggle("active", i === currentPage);
            });
        }
    }

    if (testimonialsTrack && testimonialPrev && testimonialNext) {
        updateCarouselDots();

        testimonialNext.addEventListener("click", () => {
            testimonialsTrack.scrollBy({ left: getCarouselStep(), behavior: "smooth" });
        });

        testimonialPrev.addEventListener("click", () => {
            testimonialsTrack.scrollBy({ left: -getCarouselStep(), behavior: "smooth" });
        });

        let trackScrollTimer = null;
        testimonialsTrack.addEventListener("scroll", () => {
            clearTimeout(trackScrollTimer);
            trackScrollTimer = setTimeout(updateCarouselDots, 60);
        }, { passive: true });
    }

    // Review Showcase Modal
    const reviewShowcaseModal = document.getElementById("reviewShowcaseModal");
    const closeReviewModal = document.getElementById("closeReviewModal");
    const rsClientAvatar = document.getElementById("rsClientAvatar");
    const rsClientName = document.getElementById("rsClientName");
    const rsClientRole = document.getElementById("rsClientRole");
    const rsProject = document.getElementById("rsProject");
    const rsStars = document.getElementById("rsStars");
    const rsFullReview = document.getElementById("rsFullReview");

    reviewCards.forEach((card) => {
        card.addEventListener("click", () => {
            const name = card.querySelector(".client-name").textContent;
            const role = card.querySelector(".client-role").textContent;
            const avatarEl = card.querySelector(".client-avatar");
            const fullReviewText = card.getAttribute("data-full-review") || "";
            const projectType = card.getAttribute("data-project") || "";

            rsClientName.textContent = name;
            rsClientRole.textContent = role;
            rsProject.textContent = projectType;

            if (avatarEl && avatarEl.src) {
                rsClientAvatar.style.display = "block";
                rsClientAvatar.src = avatarEl.src;
            } else {
                rsClientAvatar.style.display = "none";
            }

            rsStars.innerHTML = "";
            for (let i = 0; i < 5; i++) {
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("class", "ico ico-fill");
                const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
                use.setAttribute("href", "#i-star");
                svg.appendChild(use);
                rsStars.appendChild(svg);
            }

            rsFullReview.innerHTML = "";
            const sentences = fullReviewText.split(". ");
            sentences.forEach((sentence, index) => {
                if (sentence.trim().length > 0) {
                    const span = document.createElement("span");
                    span.className = "rs-line";
                    span.textContent = sentence + (index === sentences.length - 1 ? "" : ". ");
                    rsFullReview.appendChild(span);
                }
            });

            openModal(reviewShowcaseModal);
        });
    });

    if (closeReviewModal) {
        closeReviewModal.addEventListener("click", () => closeModal(reviewShowcaseModal));
    }

    // ==========================================
    // 11. BACKDROP CLICK & GLOBAL ESCAPE KEY
    // ==========================================
    document.querySelectorAll(".modal-overlay, .fullscreen-modal").forEach((modal) => {
        modal.addEventListener("click", (e) => {
            if (
                e.target === modal ||
                e.target.classList.contains("lightbox-content") ||
                e.target.classList.contains("viewer-content") ||
                e.target.classList.contains("review-showcase-container") ||
                e.target.classList.contains("hero-showcase-content")
            ) {
                if (modal === galleryViewerModal) {
                    closeViewer();
                } else if (modal === videoStandaloneModal) {
                    closeStandaloneVideo();
                } else {
                    closeModal(modal);
                }
            }
        });
    });

    document.addEventListener("keydown", (e) => {
        if (videoStandaloneModal && videoStandaloneModal.classList.contains("active")) {
            if (e.key === "ArrowRight" && filteredVideos.length > 1) {
                playVideoAtIndex(currentVideoIndex < filteredVideos.length - 1 ? currentVideoIndex + 1 : 0);
            }
            if (e.key === "ArrowLeft" && filteredVideos.length > 1) {
                playVideoAtIndex(currentVideoIndex > 0 ? currentVideoIndex - 1 : filteredVideos.length - 1);
            }
            if (e.key === "Escape") closeStandaloneVideo();
            return;
        }
        if (galleryViewerModal && galleryViewerModal.classList.contains("active")) {
            if (e.key === "ArrowRight") nextImage();
            if (e.key === "ArrowLeft") prevImage();
            if (e.key === "Escape") closeViewer();
            return;
        }
        if (e.key === "Escape") {
            closeMobileMenu();
            const activeModal = document.querySelector(".fullscreen-modal.active, .modal-overlay.active");
            if (activeModal) closeModal(activeModal);
        }
    });

    // ==========================================
    // 12. SMOOTH SECTION NAVIGATION & ACTIVE LINK
    // ==========================================
    const navAnchorLinks = document.querySelectorAll('.nav-links a[href^="#"], .mobile-drawer a[href^="#"], .footer-col a[href^="#"]');
    navAnchorLinks.forEach((link) => {
        link.addEventListener("click", function (e) {
            const targetId = this.getAttribute("href");
            if (!targetId || targetId === "#" || !targetId.startsWith("#")) return;
            const targetSection = document.querySelector(targetId);
            if (targetSection) {
                e.preventDefault();
                const headerOffset = siteHeader ? siteHeader.offsetHeight + 12 : 76;
                const offsetTop = targetSection.getBoundingClientRect().top + window.scrollY - headerOffset;
                window.scrollTo({
                    top: Math.max(0, offsetTop),
                    behavior: prefersReducedMotion ? "auto" : "smooth"
                });
            }
        });
    });

    const sections = document.querySelectorAll("section[id], footer[id]");
    if ("IntersectionObserver" in window && sections.length > 0) {
        const sectionObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const currentId = entry.target.getAttribute("id");
                document.querySelectorAll(".nav-links a, .mobile-nav-link").forEach((link) => {
                    link.classList.toggle("active", link.getAttribute("href") === `#${currentId}`);
                });
            });
        }, { rootMargin: "-20% 0px -68% 0px", threshold: 0 });

        sections.forEach((section) => sectionObserver.observe(section));
    }

    // ==========================================
    // 13. ANDROID CAPACITOR NATIVE BRIDGE
    // ==========================================
    if (isNativeApp && window.Capacitor && window.Capacitor.Plugins) {
        const capPlugins = window.Capacitor.Plugins;

        if (capPlugins.StatusBar) {
            try {
                capPlugins.StatusBar.setStyle({ style: "DARK" }).catch(() => {});
                capPlugins.StatusBar.setBackgroundColor({ color: "#050507" }).catch(() => {});
                capPlugins.StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
            } catch (_) {}
        }

        if (capPlugins.SplashScreen) {
            try {
                capPlugins.SplashScreen.hide().catch(() => {});
            } catch (_) {}
        }

        if (capPlugins.App && typeof capPlugins.App.addListener === "function") {
            capPlugins.App.addListener("backButton", () => {
                if (videoStandaloneModal && videoStandaloneModal.classList.contains("active")) {
                    closeStandaloneVideo();
                    return;
                }
                if (galleryViewerModal && galleryViewerModal.classList.contains("active")) {
                    closeViewer();
                    return;
                }
                const activeModal = document.querySelector(".fullscreen-modal.active, .modal-overlay.active");
                if (activeModal) {
                    closeModal(activeModal);
                    return;
                }
                const mobileDrawer = document.querySelector(".mobile-drawer.active");
                if (mobileDrawer) {
                    closeMobileMenu();
                    return;
                }
                if (window.scrollY > 140) {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                    return;
                }
                capPlugins.App.exitApp();
            });
        }
    }
})();
