// js/network-bg-f1.js - Fondo con nodos interactivos
let animationFrameId = null;
let isInitialized = false;
let isDragging = false;
let draggedPoint = null;
let mouseX = 0;
let mouseY = 0;
let currentCanvas = null;
let currentPoints = null;
let waveState = null;
let pageInteractionHandler = null;
let canvasWaveHandler = null;

// Funciones de manejo de eventos (scope global)
function getPointAtPosition(x, y, points) {
    const clickRadius = 8; // Radio de detección para clicks
    for (let i = points.length - 1; i >= 0; i--) {
        const p = points[i];
        const dx = p.x - x;
        const dy = p.y - y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance <= clickRadius) {
            return p;
        }
    }
    return null;
}

function getMousePos(canvas, evt) {
    const rect = canvas.getBoundingClientRect();
    // Funciona tanto para eventos de mouse como táctiles
    const clientX = evt.clientX || evt.touches?.[0]?.clientX || 0;
    const clientY = evt.clientY || evt.touches?.[0]?.clientY || 0;
    return {
        x: clientX - rect.left,
        y: clientY - rect.top
    };
}

function handleMouseDown(e) {
    if (!currentCanvas || !currentPoints) return;

    const pos = getMousePos(currentCanvas, e);
    const clickedPoint = getPointAtPosition(pos.x, pos.y, currentPoints);

    if (clickedPoint) {
        isDragging = true;
        draggedPoint = clickedPoint;
        draggedPoint.isDragging = true;
        currentCanvas.style.cursor = 'grabbing';
        e.preventDefault();
    }
}

function handleMouseMove(e) {
    if (!currentCanvas || !currentPoints) return;

    const pos = getMousePos(currentCanvas, e);
    mouseX = pos.x;
    mouseY = pos.y;

    if (isDragging && draggedPoint) {
        draggedPoint.x = pos.x;
        draggedPoint.y = pos.y;
        e.preventDefault();
    } else {
        // Cambiar cursor si está sobre un nodo
        const hoveredPoint = getPointAtPosition(pos.x, pos.y, currentPoints);
        currentCanvas.style.cursor = hoveredPoint ? 'grab' : 'default';
    }
}

function handleMouseUp(e) {
    if (isDragging && draggedPoint) {
        isDragging = false;
        draggedPoint.isDragging = false;
        draggedPoint = null;
        if (currentCanvas) {
            currentCanvas.style.cursor = 'default';
        }
        e.preventDefault();
    }
}

// Funciones para dispositivos táctiles
function handleTouchStart(e) {
    if (!currentCanvas || !currentPoints) return;

    e.preventDefault();
    const touch = e.touches[0];
    const pos = getMousePos(currentCanvas, touch);
    const clickedPoint = getPointAtPosition(pos.x, pos.y, currentPoints);

    if (clickedPoint) {
        isDragging = true;
        draggedPoint = clickedPoint;
        draggedPoint.isDragging = true;
    }
}

function handleTouchMove(e) {
    if (!currentCanvas || !currentPoints) return;

    e.preventDefault();
    if (isDragging && draggedPoint && e.touches[0]) {
        const touch = e.touches[0];
        const pos = getMousePos(currentCanvas, touch);
        draggedPoint.x = pos.x;
        draggedPoint.y = pos.y;
    }
}

function handleTouchEnd(e) {
    if (isDragging && draggedPoint) {
        isDragging = false;
        draggedPoint.isDragging = false;
        draggedPoint = null;
        e.preventDefault();
    }
}

function initNetworkF1() {
    // Limpiamos cualquier animación existente antes de inicializar
    cleanupF1();

    const canvas = document.getElementById('networkBg');
    if (!canvas) {
        console.error('Canvas element not found');
        return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        console.error('Could not get canvas context');
        return;
    }

    // Asignar referencias globales
    currentCanvas = canvas;

    let POINTS = 80;
    let threshold = 150;
    let points = [];
    let pulseTime = 0;  // Añadimos variable para controlar el pulso

    function resize() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        POINTS = Math.floor((canvas.width * canvas.height) / 8000);
        POINTS = Math.max(20, Math.min(POINTS, 150));
        threshold = Math.max(canvas.width, canvas.height) / 10;
        initPoints();
    }

    const style = getComputedStyle(document.documentElement);
    const lineColor = style.getPropertyValue('--color5').trim() || '#ffffff';
    const nodeColor = style.getPropertyValue('--color5').trim() || '#ffffff';
    const alphaLine = 0.7;

    function hexToRgba(hex, a) {
        const c = hex.replace('#', '');
        const num = parseInt(c, 16);
        const r = num >> 16;
        const g = (num >> 8) & 0xff;
        const b = num & 0xff;
        return `rgba(${r},${g},${b},${a})`;
    }

    function initPoints() {
        points = Array.from({ length: POINTS }).map(() => ({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            vx: (Math.random() - 0.5) * 0.5,
            vy: (Math.random() - 0.5) * 0.5,
            ox: 0,
            oy: 0,
            ovx: 0,
            ovy: 0,
            energy: 0,
            hop: -1,
            sway: 0.65 + Math.random() * 0.7,
            phase: Math.random() * Math.PI * 2,
            isDragging: false
        }));
        // Asignar referencia a los puntos
        currentPoints = points;
        waveState = null;
    }

    function buildNeighbors() {
        const neighbors = Array.from({ length: points.length }, () => []);
        for (let i = 0; i < points.length; i++) {
            for (let j = i + 1; j < points.length; j++) {
                const dx = points[i].x - points[j].x;
                const dy = points[i].y - points[j].y;
                if (Math.hypot(dx, dy) < threshold) {
                    neighbors[i].push(j);
                    neighbors[j].push(i);
                }
            }
        }
        return neighbors;
    }

    function triggerWave(originX, originY) {
        if (!points.length) return;

        let start = 0;
        let best = Infinity;
        for (let i = 0; i < points.length; i++) {
            const dx = points[i].x - originX;
            const dy = points[i].y - originY;
            const dist = dx * dx + dy * dy;
            if (dist < best) {
                best = dist;
                start = i;
            }
        }

        const neighbors = buildNeighbors();
        const hops = new Array(points.length).fill(-1);
        const queue = [start];
        hops[start] = 0;
        for (let q = 0; q < queue.length; q++) {
            const current = queue[q];
            for (const next of neighbors[current]) {
                if (hops[next] === -1) {
                    hops[next] = hops[current] + 1;
                    queue.push(next);
                }
            }
        }

        // Los nodos de otra constelación también reciben la onda, un poco después
        let maxHop = 0;
        for (let i = 0; i < points.length; i++) {
            if (hops[i] === -1) {
                const dx = points[i].x - originX;
                const dy = points[i].y - originY;
                hops[i] = 2 + Math.floor(Math.hypot(dx, dy) / Math.max(threshold, 1));
            }
            points[i].hop = hops[i];
            if (hops[i] > maxHop) maxHop = hops[i];
        }

        waveState = {
            born: performance.now(),
            originX,
            originY,
            maxHop
        };
    }

    window.triggerNetworkWave = function (originX, originY) {
        const x = typeof originX === 'number' ? originX : canvas.width / 2;
        const y = typeof originY === 'number' ? originY : canvas.height / 2;
        triggerWave(x, y);
    };

    function updatePoints() {
        const now = performance.now();
        const hopDelay = 70;
        const impulseLife = 820;

        for (const p of points) {
            if (waveState && p.hop >= 0) {
                const age = now - waveState.born - p.hop * hopDelay;
                if (age > 0 && age < impulseLife) {
                    const envelope = Math.sin((age / impulseLife) * Math.PI);
                    const falloff = Math.pow(0.9, p.hop);
                    const dx = p.x - waveState.originX;
                    const dy = p.y - waveState.originY;
                    const angle = Math.atan2(dy, dx) + Math.sin(p.phase + age * 0.01) * 0.85;
                    const force = 1.7 * envelope * falloff * p.sway;
                    p.ovx += Math.cos(angle) * force;
                    p.ovy += Math.sin(angle) * force;
                    p.energy = Math.max(p.energy, envelope * falloff);
                }
            }

            // Inercia del impulso y regreso suave al movimiento natural
            p.ovx *= 0.9;
            p.ovy *= 0.9;
            p.ox += p.ovx;
            p.oy += p.ovy;
            p.ox *= 0.9;
            p.oy *= 0.9;
            p.energy *= 0.94;

            if (!p.isDragging) {
                p.x += p.vx;
                p.y += p.vy;

                if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
                if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

                p.x = Math.max(0, Math.min(canvas.width, p.x));
                p.y = Math.max(0, Math.min(canvas.height, p.y));
            }
        }

        if (waveState && now - waveState.born > waveState.maxHop * hopDelay + impulseLife + 200) {
            waveState = null;
        }
    }

    function draw() {
        if (!ctx || !canvas) return;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        updatePoints();

        // Actualizamos el tiempo del pulso
        pulseTime += 0.001;

        // Función personalizada para el pulso con tiempos específicos
        const normalizedTime = (Math.sin(pulseTime) + 1) / 2; // Normaliza a 0-1
        let pulseOpacity;

        if (normalizedTime < 0.2) {
            // Estado 1: Opacidad 0.5 por 1 segundo
            pulseOpacity = 0.5;
        } else if (normalizedTime < 0.25) {
            // Estado 2: Transición rápida a 0.2 (0.5 segundos)
            const t = (normalizedTime - 0.2) * 20; // Normaliza a 0-1
            pulseOpacity = 0.5 - (0.3 * t); // Transición lineal de 0.5 a 0.2
        } else if (normalizedTime < 0.3) {
            // Estado 3: Opacidad 0.2 por 0.5 segundos
            pulseOpacity = 0.2;
        } else if (normalizedTime < 0.35) {
            // Estado 4: Transición suave a 0.5 (0.5 segundos)
            const t = (normalizedTime - 0.3) * 20; // Normaliza a 0-1
            pulseOpacity = 0.2 + (0.3 * (1 - Math.cos(t * Math.PI)) / 2); // Curva suave de 0.2 a 0.5
        } else {
            // Estado 5: Opacidad 0.5 por 1 segundo
            pulseOpacity = 0.5;
        }

        // Dibuja las conexiones primero
        ctx.strokeStyle = hexToRgba(lineColor, alphaLine);
        ctx.lineWidth = 2;
        for (let i = 0; i < POINTS; i++) {
            for (let j = i + 1; j < POINTS; j++) {
                const p = points[i];
                const q = points[j];
                const dx = (p.x + p.ox) - (q.x + q.ox);
                const dy = (p.y + p.oy) - (q.y + q.oy);
                const dist = Math.hypot(dx, dy);
                if (dist < threshold) {
                    const opacity = Math.pow(1 - dist / threshold, 1.5);
                    ctx.globalAlpha = opacity * alphaLine;
                    ctx.beginPath();
                    ctx.moveTo(p.x + p.ox, p.y + p.oy);
                    ctx.lineTo(q.x + q.ox, q.y + q.oy);
                    ctx.stroke();
                }
            }
        }

        // Dibuja los nodos con opacidad pulsante
        for (const p of points) {
            if (p.isDragging) {
                // Nodo siendo arrastrado - más grande y brillante
                ctx.globalAlpha = 1.0;
                ctx.fillStyle = hexToRgba(nodeColor, 1.0);
                ctx.beginPath();
                ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
                ctx.fill();

                // Añadir un borde brillante
                ctx.strokeStyle = hexToRgba(nodeColor, 0.8);
                ctx.lineWidth = 2;
                ctx.stroke();
            } else {
                // Nodo normal con opacidad pulsante; brilla cuando le llega la onda
                const glow = Math.min(1, pulseOpacity + p.energy * 0.55);
                ctx.globalAlpha = glow;
                ctx.fillStyle = hexToRgba(nodeColor, glow);
                ctx.beginPath();
                ctx.arc(p.x + p.ox, p.y + p.oy, 4 + p.energy * 3.4, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function animate() {
        if (!isInitialized) return;
        draw();
        animationFrameId = requestAnimationFrame(animate);
    }

    pageInteractionHandler = function (event) {
        const target = event.target;
        if (!target || !target.closest) return;

        const interactive = target.closest('#redirForm, #searchInput, #commentForm, #modeSwitch, .card, .subtle-link, .code-suggestion, .switch-container');
        if (!interactive && event.type !== 'submit') return;

        let originX = canvas.width / 2;
        let originY = canvas.height / 2;
        if (typeof event.clientX === 'number' && (event.clientX || event.clientY)) {
            originX = event.clientX;
            originY = event.clientY;
        } else {
            const card = document.querySelector('.card');
            if (card) {
                const rect = card.getBoundingClientRect();
                originX = rect.left + rect.width / 2;
                originY = rect.top + rect.height / 2;
            }
        }
        triggerWave(originX, originY);
    };

    document.addEventListener('pointerdown', pageInteractionHandler);
    document.addEventListener('submit', pageInteractionHandler, true);
    document.addEventListener('focusin', pageInteractionHandler);
    canvasWaveHandler = function (event) {
        if (isDragging) return;
        triggerWave(event.clientX, event.clientY);
    };
    canvas.addEventListener('click', canvasWaveHandler);

    // Agregar event listeners para mouse
    canvas.addEventListener('mousedown', handleMouseDown);
    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mouseup', handleMouseUp);
    canvas.addEventListener('mouseleave', handleMouseUp);

    // Agregar event listeners para dispositivos táctiles
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });

    resize();
    initPoints();
    window.addEventListener('resize', resize);

    isInitialized = true;
    animate();
}

function cleanupF1() {
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    isInitialized = false;
    isDragging = false;
    draggedPoint = null;
    waveState = null;

    if (pageInteractionHandler) {
        document.removeEventListener('pointerdown', pageInteractionHandler);
        document.removeEventListener('submit', pageInteractionHandler, true);
        document.removeEventListener('focusin', pageInteractionHandler);
        pageInteractionHandler = null;
    }

    // Limpiamos el canvas si existe
    const canvas = document.getElementById('networkBg');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        // Remover event listeners
        if (canvasWaveHandler) {
            canvas.removeEventListener('click', canvasWaveHandler);
            canvasWaveHandler = null;
        }
        canvas.removeEventListener('mousedown', handleMouseDown);
        canvas.removeEventListener('mousemove', handleMouseMove);
        canvas.removeEventListener('mouseup', handleMouseUp);
        canvas.removeEventListener('mouseleave', handleMouseUp);
        canvas.removeEventListener('touchstart', handleTouchStart);
        canvas.removeEventListener('touchmove', handleTouchMove);
        canvas.removeEventListener('touchend', handleTouchEnd);
    }

    // Limpiar referencias globales
    currentCanvas = null;
    currentPoints = null;
}

// Exportar funciones para uso global
window.initNetworkF1 = initNetworkF1;
window.cleanupF1 = cleanupF1; 