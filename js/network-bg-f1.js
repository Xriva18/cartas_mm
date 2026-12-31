// js/network-bg-f1.js - Fondo con constelaciones interactivas (conjunto unido + entorno cercano)
(function () {
    'use strict';

    let animationFrameId = null;
    let isInitialized = false;
    let isDragging = false;
    let draggedIndex = -1;
    let hoveredIndex = -1;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let lastPointerX = 0;
    let lastPointerY = 0;

    // Conjunto conectado actualmente seleccionado/arrastrado (en orden BFS por saltos)
    let activeCluster = [];
    let activeClusterSet = new Set();

    let currentCanvas = null;
    let currentCtx = null;
    let activeResizeHandler = null;
    let activePageshowHandler = null;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let POINTS = 80;
    let threshold = 150;
    let points = [];
    let adjacency = [];
    let edges = [];
    let scheduledImpulses = [];
    let edgeFlashes = [];

    let pulseTime = 0;
    let lastFrameTime = 0;
    let nodeRgb = { r: 255, g: 255, b: 255 };

    const ALPHA_LINE = 0.7;
    const CLICK_RADIUS = 15;
    const MAX_CLUSTER_HOPS = 5;
    const MAX_CLUSTER_NODES = 18;
    const VISIBLE_CHAIN_RATIO = 0.84; // Enlaces claramente visibles que forman la constelación
    const DIRECT_CHAIN_RATIO = 0.96;  // Incluye cualquier enlace directo visible del nodo elegido
    const NEARBY_WAKE_RATIO = 1.45;   // Radio de reacción ligera en nodos cercanos no unidos
    const MAX_OFFSET_SPEED = 240;     // px/s
    const MAX_DRAG_FOLLOW_SPEED = 900; // px/s

    function parseHexColor(hex, fallback) {
        if (!hex || typeof hex !== 'string') return fallback;
        const clean = hex.trim().replace('#', '');
        if (clean.length === 3) {
            return {
                r: parseInt(clean[0] + clean[0], 16),
                g: parseInt(clean[1] + clean[1], 16),
                b: parseInt(clean[2] + clean[2], 16)
            };
        }
        if (clean.length === 6) {
            const num = parseInt(clean, 16);
            if (!Number.isNaN(num)) {
                return {
                    r: (num >> 16) & 0xff,
                    g: (num >> 8) & 0xff,
                    b: num & 0xff
                };
            }
        }
        return fallback;
    }

    function rgba(rgb, alpha) {
        return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha.toFixed(3)})`;
    }

    function createPoint(x, y) {
        // Velocidad natural equivalente al fondo original (~0.5 px/frame a 60fps)
        const baseVx = (Math.random() - 0.5) * 30;
        const baseVy = (Math.random() - 0.5) * 30;
        const springK = 5.4 + Math.random() * 1.8;
        const springDamp = 2 * Math.sqrt(springK) * (0.84 + Math.random() * 0.08);

        return {
            baseX: x,
            baseY: y,
            baseVx,
            baseVy,
            // Perturbación elástica temporal que regresa suavemente a la deriva natural
            offX: 0,
            offY: 0,
            offVx: 0,
            offVy: 0,
            // Velocidad de seguimiento suave mientras el conjunto es arrastrado
            followVx: 0,
            followVy: 0,
            // Inercia suave al soltar el conjunto tras arrastrarlo
            releaseVx: 0,
            releaseVy: 0,
            dragVx: 0,
            dragVy: 0,
            x,
            y,
            springK,
            springDamp,
            mass: 0.85 + Math.random() * 0.35,
            swirlOffset: (Math.random() < 0.5 ? -1 : 1) * (0.08 + Math.random() * 0.2),
            highlight: 0,
            isDragging: false,
            inDraggedCluster: false
        };
    }

    function initPoints() {
        points = Array.from({ length: POINTS }, () =>
            createPoint(Math.random() * width, Math.random() * height)
        );
        scheduledImpulses = [];
        edgeFlashes = [];
        activeCluster = [];
        activeClusterSet.clear();
        rebuildGraph();
    }

    function resize() {
        if (!currentCanvas || !currentCtx) return;

        const prevW = width;
        const prevH = height;

        width = window.innerWidth;
        height = window.innerHeight;
        dpr = Math.min(window.devicePixelRatio || 1, 2);

        currentCanvas.width = Math.round(width * dpr);
        currentCanvas.height = Math.round(height * dpr);
        currentCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        POINTS = Math.floor((width * height) / 8000);
        POINTS = Math.max(20, Math.min(POINTS, 150));
        threshold = Math.max(width, height) / 10;

        if (points.length === 0 || prevW === 0 || prevH === 0) {
            initPoints();
            return;
        }

        const scaleX = width / prevW;
        const scaleY = height / prevH;
        for (const p of points) {
            p.baseX = Math.max(0, Math.min(width, p.baseX * scaleX));
            p.baseY = Math.max(0, Math.min(height, p.baseY * scaleY));
            p.x = Math.max(0, Math.min(width, p.baseX + p.offX));
            p.y = Math.max(0, Math.min(height, p.baseY + p.offY));
        }

        while (points.length < POINTS) {
            points.push(createPoint(Math.random() * width, Math.random() * height));
        }
        if (isDragging) {
            endNodeInteraction();
        }
        if (points.length > POINTS) {
            points.length = POINTS;
            if (hoveredIndex >= points.length) {
                hoveredIndex = -1;
            }
        }

        scheduledImpulses = [];
        edgeFlashes = [];
        rebuildGraph();
    }

    function rebuildGraph() {
        const n = points.length;
        adjacency = Array.from({ length: n }, () => []);
        edges = [];
        const thresholdSq = threshold * threshold;

        for (let i = 0; i < n; i++) {
            const p = points[i];
            for (let j = i + 1; j < n; j++) {
                const q = points[j];
                const dx = q.x - p.x;
                const dy = q.y - p.y;
                const distSq = dx * dx + dy * dy;
                if (distSq < thresholdSq) {
                    const dist = Math.sqrt(distSq);
                    const proximity = 1 - dist / threshold;
                    adjacency[i].push({ idx: j, dist, proximity });
                    adjacency[j].push({ idx: i, dist, proximity });
                    edges.push({ i, j, dist, proximity });
                }
            }
        }
    }

    function addOffsetVelocity(p, vx, vy) {
        p.offVx += vx;
        p.offVy += vy;
        const speed = Math.hypot(p.offVx, p.offVy);
        if (speed > MAX_OFFSET_SPEED) {
            const ratio = MAX_OFFSET_SPEED / speed;
            p.offVx *= ratio;
            p.offVy *= ratio;
        }
    }

    // Recorre todo el conjunto conectado (constelación) unido al nodo seleccionado
    // priorizando los enlaces más fuertes y evitando saltar por hilos casi invisibles
    function findConnectedConstellation(rootIdx) {
        const root = points[rootIdx];
        if (!root) return [];

        const visited = new Set([rootIdx]);
        const result = [
            {
                idx: rootIdx,
                parentIdx: -1,
                hop: 0,
                strength: 1,
                relX: 0,
                relY: 0,
                distFromRoot: 0,
                edgeDist: 0
            }
        ];

        // Frontera priorizada por mayor fuerza de conexión (estilo Dijkstra ligero)
        const frontier = [];

        function pushNeighbors(nodeEntry) {
            if (nodeEntry.hop >= MAX_CLUSTER_HOPS) return;
            const nbrs = adjacency[nodeEntry.idx] || [];
            const maxRatio = nodeEntry.hop === 0 ? DIRECT_CHAIN_RATIO : VISIBLE_CHAIN_RATIO;
            const maxEdgeDist = threshold * maxRatio;

            for (let i = 0; i < nbrs.length; i++) {
                const nbr = nbrs[i];
                if (visited.has(nbr.idx)) continue;
                if (nbr.dist > maxEdgeDist) continue;

                const target = points[nbr.idx];
                if (!target) continue;

                const distFromRoot = Math.hypot(target.x - root.x, target.y - root.y);
                if (distFromRoot > threshold * 3.6) continue;

                const hopDecay = nodeEntry.hop === 0 ? 0.88 : 0.78;
                const nextStrength = nodeEntry.strength * (hopDecay + 0.12 * nbr.proximity);
                if (nextStrength < 0.2) continue;

                frontier.push({
                    idx: nbr.idx,
                    parentIdx: nodeEntry.idx,
                    hop: nodeEntry.hop + 1,
                    strength: nextStrength,
                    distFromRoot,
                    edgeDist: nbr.dist
                });
            }
        }

        pushNeighbors(result[0]);

        while (frontier.length > 0 && result.length < MAX_CLUSTER_NODES) {
            // Elegir el candidato con mayor fuerza acumulada
            let bestPos = 0;
            for (let i = 1; i < frontier.length; i++) {
                if (frontier[i].strength > frontier[bestPos].strength) {
                    bestPos = i;
                }
            }
            const next = frontier.splice(bestPos, 1)[0];
            if (visited.has(next.idx)) continue;

            visited.add(next.idx);
            const node = points[next.idx];
            const parent = points[next.parentIdx];

            const entry = {
                idx: next.idx,
                parentIdx: next.parentIdx,
                hop: next.hop,
                strength: next.strength,
                relX: node.x - parent.x,
                relY: node.y - parent.y,
                distFromRoot: next.distFromRoot,
                edgeDist: next.edgeDist
            };

            result.push(entry);
            pushNeighbors(entry);
        }

        // Ordenar por salto (hop) ascendente para que el padre siempre se actualice antes que el hijo
        result.sort((a, b) => a.hop - b.hop);
        return result;
    }

    function clearActiveCluster() {
        for (let i = 0; i < activeCluster.length; i++) {
            const p = points[activeCluster[i].idx];
            if (p) {
                p.inDraggedCluster = false;
                p.followVx = 0;
                p.followVy = 0;
            }
        }
        activeCluster = [];
        activeClusterSet.clear();
    }

    // Dispara una onda orgánica que recorre TODO el conjunto unido al nodo seleccionado
    // y perturba ligeramente a los nodos cercanos al borde del conjunto
    function triggerClusterClickWave(cluster, intensityScale) {
        if (!cluster || cluster.length === 0) return;

        const scale = typeof intensityScale === 'number' ? intensityScale : 1;
        const rootEntry = cluster[0];
        const root = points[rootEntry.idx];
        if (!root) return;

        const clusterSet = new Set(cluster.map((c) => c.idx));
        root.highlight = Math.min(1, root.highlight + 0.95 * scale);

        // 1) Propagar por TODOS los nodos unidos en la constelación seleccionada
        for (let i = 1; i < cluster.length; i++) {
            const item = cluster[i];
            const target = points[item.idx];
            const parent = points[item.parentIdx];
            if (!target || !parent || target.isDragging) continue;

            const fromParentAngle = Math.atan2(target.y - parent.y, target.x - parent.x);
            const fromRootAngle = Math.atan2(target.y - root.y, target.x - root.x);
            const diff = Math.atan2(
                Math.sin(fromParentAngle - fromRootAngle),
                Math.cos(fromParentAngle - fromRootAngle)
            );
            const angle = fromRootAngle + diff * 0.55 + target.swirlOffset * 0.7;

            // Intensidad orgánica a lo largo de toda la constelación (más viva cerca del origen)
            const strength = (185 * item.strength * scale) / target.mass;
            const delay = Math.min(0.42, item.hop * 0.068 + (item.edgeDist / Math.max(1, threshold)) * 0.035);

            scheduledImpulses.push({
                targetIdx: item.idx,
                delay,
                vx: Math.cos(angle) * strength,
                vy: Math.sin(angle) * strength,
                highlight: Math.min(0.9, (0.38 + 0.52 * item.strength) * scale),
                fromCluster: true
            });

            // Destello suave recorriendo cada enlace del conjunto unido
            edgeFlashes.push({
                fromIdx: item.parentIdx,
                toIdx: item.idx,
                progress: -Math.max(0, (item.hop - 1) * 0.35),
                duration: 0.22,
                intensity: Math.min(0.8, (0.35 + 0.45 * item.strength) * scale)
            });
        }

        // 2) Nodos cercanos NO unidos al conjunto: reaccionan ligeramente al entorno del conjunto
        const nearbyRadius = threshold * NEARBY_WAKE_RATIO;
        for (let i = 0; i < points.length; i++) {
            if (clusterSet.has(i)) continue;
            const candidate = points[i];
            if (!candidate || candidate.isDragging) continue;

            let closestDist = nearbyRadius;
            let closestMember = null;
            for (let c = 0; c < cluster.length; c++) {
                const member = points[cluster[c].idx];
                if (!member) continue;
                const d = Math.hypot(candidate.x - member.x, candidate.y - member.y);
                if (d < closestDist) {
                    closestDist = d;
                    closestMember = { node: member, strength: cluster[c].strength, hop: cluster[c].hop };
                }
            }

            if (!closestMember) continue;

            const norm = Math.max(0, 1 - closestDist / nearbyRadius);
            const falloff = norm * norm;
            if (falloff <= 0.025) continue;

            const angle =
                Math.atan2(candidate.y - closestMember.node.y, candidate.x - closestMember.node.x) +
                candidate.swirlOffset;
            const strength = (78 * falloff * closestMember.strength * scale) / candidate.mass;
            const delay = 0.1 + closestMember.hop * 0.05 + (closestDist / nearbyRadius) * 0.12;

            scheduledImpulses.push({
                targetIdx: i,
                delay,
                vx: Math.cos(angle) * strength,
                vy: Math.sin(angle) * strength,
                highlight: 0.3 * falloff * closestMember.strength * scale,
                fromCluster: false
            });
        }
    }

    // Mientras se arrastra un nodo, TODO su conjunto conectado lo acompaña suavemente
    // como una estructura viva y elástica, perturbando ligeramente solo a los nodos próximos
    function updateDraggedCluster(dt) {
        if (!isDragging || !dragMoved || activeCluster.length <= 1) return;

        // Sub-pasos para estabilidad perfecta de la elasticidad incluso si varía el framerate
        const steps = dt > 0.02 ? 2 : 1;
        const h = dt / steps;

        for (let s = 0; s < steps; s++) {
            for (let i = 1; i < activeCluster.length; i++) {
                const item = activeCluster[i];
                const node = points[item.idx];
                const parent = points[item.parentIdx];
                if (!node || !parent) continue;

                // Posición objetivo elástica siguiendo al nodo padre del conjunto
                const targetX = Math.max(4, Math.min(width - 4, parent.x + item.relX));
                const targetY = Math.max(4, Math.min(height - 4, parent.y + item.relY));

                // Rigidez progresivamente más suave en saltos lejanos para un efecto orgánico fluido
                const hopFactor = Math.pow(0.76, item.hop - 1);
                const stiffness = (12 + 20 * hopFactor) / node.mass;
                const damping = 2 * Math.sqrt(stiffness) * 0.9;

                const ax = (targetX - node.x) * stiffness - node.followVx * damping;
                const ay = (targetY - node.y) * stiffness - node.followVy * damping;

                node.followVx += ax * h;
                node.followVy += ay * h;

                const speed = Math.hypot(node.followVx, node.followVy);
                if (speed > MAX_DRAG_FOLLOW_SPEED) {
                    const ratio = MAX_DRAG_FOLLOW_SPEED / speed;
                    node.followVx *= ratio;
                    node.followVy *= ratio;
                }

                node.x = Math.max(0, Math.min(width, node.x + node.followVx * h));
                node.y = Math.max(0, Math.min(height, node.y + node.followVy * h));
                node.baseX = node.x;
                node.baseY = node.y;
                node.offX = 0;
                node.offY = 0;
                node.offVx = 0;
                node.offVy = 0;

                node.highlight = Math.max(node.highlight, 0.35 + 0.55 * item.strength);
            }
        }

        // Perturbación ligera en los nodos cercanos no pertenecientes al conjunto arrastrado
        const wakeRadius = threshold * NEARBY_WAKE_RATIO;
        for (let i = 0; i < points.length; i++) {
            if (activeClusterSet.has(i)) continue;
            const candidate = points[i];
            if (!candidate || candidate.isDragging) continue;

            let bestDist = wakeRadius;
            let bestVx = 0;
            let bestVy = 0;
            let bestStrength = 0;

            for (let c = 0; c < activeCluster.length; c++) {
                const item = activeCluster[c];
                const member = points[item.idx];
                if (!member) continue;
                const mvx = c === 0 ? member.dragVx : member.followVx;
                const mvy = c === 0 ? member.dragVy : member.followVy;
                if (Math.hypot(mvx, mvy) < 12) continue;

                const d = Math.hypot(candidate.x - member.x, candidate.y - member.y);
                if (d < bestDist) {
                    bestDist = d;
                    bestVx = mvx;
                    bestVy = mvy;
                    bestStrength = item.strength;
                }
            }

            if (bestDist < wakeRadius) {
                const norm = Math.max(0, 1 - bestDist / wakeRadius);
                const falloff = norm * norm;
                if (falloff > 0.025) {
                    const pull = (0.3 * falloff * bestStrength * Math.min(1, dt * 8)) / candidate.mass;
                    addOffsetVelocity(candidate, bestVx * pull, bestVy * pull);
                    candidate.highlight = Math.min(
                        0.45,
                        Math.max(candidate.highlight, 0.25 * falloff * bestStrength)
                    );
                }
            }
        }
    }

    function updateScheduledImpulses(dt) {
        for (let i = scheduledImpulses.length - 1; i >= 0; i--) {
            const item = scheduledImpulses[i];
            item.delay -= dt;
            if (item.delay <= 0) {
                scheduledImpulses.splice(i, 1);
                const p = points[item.targetIdx];
                if (p && !p.isDragging && !p.inDraggedCluster) {
                    addOffsetVelocity(p, item.vx, item.vy);
                    p.highlight = Math.min(1, Math.max(p.highlight, item.highlight));
                }
            }
        }

        for (let i = edgeFlashes.length - 1; i >= 0; i--) {
            const flash = edgeFlashes[i];
            flash.progress += dt / flash.duration;
            if (flash.progress >= 1) {
                edgeFlashes.splice(i, 1);
            }
        }
    }

    function updatePoints(dt) {
        updateDraggedCluster(dt);
        updateScheduledImpulses(dt);

        const highlightDecay = Math.exp(-2.0 * dt);
        const releaseDecay = Math.exp(-2.8 * dt);

        for (let i = 0; i < points.length; i++) {
            const p = points[i];

            if (p.isDragging) {
                const dragDecay = Math.exp(-10 * dt);
                p.dragVx *= dragDecay;
                p.dragVy *= dragDecay;
                p.highlight = 1;
                continue;
            }

            if (p.inDraggedCluster) {
                p.highlight *= highlightDecay;
                if (p.highlight < 0.004) p.highlight = 0;
                continue;
            }

            // 1) Movimiento natural continuo del fondo (nunca se detiene)
            p.baseX += (p.baseVx + p.releaseVx) * dt;
            p.baseY += (p.baseVy + p.releaseVy) * dt;

            p.releaseVx *= releaseDecay;
            p.releaseVy *= releaseDecay;
            if (Math.abs(p.releaseVx) < 0.05) p.releaseVx = 0;
            if (Math.abs(p.releaseVy) < 0.05) p.releaseVy = 0;

            if (p.baseX < 0) {
                p.baseX = 0;
                p.baseVx = Math.abs(p.baseVx);
                p.releaseVx = Math.abs(p.releaseVx) * 0.5;
            } else if (p.baseX > width) {
                p.baseX = width;
                p.baseVx = -Math.abs(p.baseVx);
                p.releaseVx = -Math.abs(p.releaseVx) * 0.5;
            }

            if (p.baseY < 0) {
                p.baseY = 0;
                p.baseVy = Math.abs(p.baseVy);
                p.releaseVy = Math.abs(p.releaseVy) * 0.5;
            } else if (p.baseY > height) {
                p.baseY = height;
                p.baseVy = -Math.abs(p.baseVy);
                p.releaseVy = -Math.abs(p.releaseVy) * 0.5;
            }

            // 2) Desplazamiento elástico local con retorno progresivo a su trayectoria habitual
            if (
                Math.abs(p.offX) > 0.01 ||
                Math.abs(p.offY) > 0.01 ||
                Math.abs(p.offVx) > 0.01 ||
                Math.abs(p.offVy) > 0.01
            ) {
                const ax = -p.springK * p.offX - p.springDamp * p.offVx;
                const ay = -p.springK * p.offY - p.springDamp * p.offVy;
                p.offVx += ax * dt;
                p.offVy += ay * dt;
                p.offX += p.offVx * dt;
                p.offY += p.offVy * dt;

                if (
                    Math.abs(p.offX) < 0.02 &&
                    Math.abs(p.offY) < 0.02 &&
                    Math.abs(p.offVx) < 0.05 &&
                    Math.abs(p.offVy) < 0.05
                ) {
                    p.offX = 0;
                    p.offY = 0;
                    p.offVx = 0;
                    p.offVy = 0;
                }
            }

            p.x = Math.max(0, Math.min(width, p.baseX + p.offX));
            p.y = Math.max(0, Math.min(height, p.baseY + p.offY));

            p.highlight *= highlightDecay;
            if (p.highlight < 0.004) p.highlight = 0;
        }
    }

    function getPulseOpacity() {
        const normalizedTime = (Math.sin(pulseTime) + 1) / 2;
        if (normalizedTime < 0.2) {
            return 0.5;
        } else if (normalizedTime < 0.25) {
            const t = (normalizedTime - 0.2) * 20;
            return 0.5 - 0.3 * t;
        } else if (normalizedTime < 0.3) {
            return 0.2;
        } else if (normalizedTime < 0.35) {
            const t = (normalizedTime - 0.3) * 20;
            return 0.2 + (0.3 * (1 - Math.cos(t * Math.PI))) / 2;
        }
        return 0.5;
    }

    function draw() {
        if (!currentCtx || !currentCanvas) return;
        const ctx = currentCtx;

        ctx.clearRect(0, 0, width, height);

        const pulseOpacity = getPulseOpacity();

        // 1) Dibujar conexiones manteniendo el diseño original de líneas blancas
        ctx.lineCap = 'round';
        for (let e = 0; e < edges.length; e++) {
            const edge = edges[e];
            const p = points[edge.i];
            const q = points[edge.j];

            const baseOpacity = Math.pow(edge.proximity, 1.5) * ALPHA_LINE * ALPHA_LINE;
            const bothActive = activeClusterSet.has(edge.i) && activeClusterSet.has(edge.j);
            const localBoost =
                Math.max(p.highlight, q.highlight) * (bothActive ? 0.42 : 0.3) * edge.proximity;
            const alpha = Math.min(0.95, baseOpacity + localBoost);

            ctx.strokeStyle = rgba(nodeRgb, alpha);
            ctx.lineWidth = 2 + Math.min(p.highlight, q.highlight) * 0.5;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.stroke();
        }

        // 2) Pulso sutil viajando por los enlaces de la constelación activada
        for (let i = 0; i < edgeFlashes.length; i++) {
            const flash = edgeFlashes[i];
            if (flash.progress <= 0) continue;
            const from = points[flash.fromIdx];
            const to = points[flash.toIdx];
            if (!from || !to) continue;

            const dist = Math.hypot(to.x - from.x, to.y - from.y);
            if (dist > threshold * 1.4) continue;

            const headT = Math.min(1, flash.progress);
            const tailT = Math.max(0, headT - 0.4);
            const hx = from.x + (to.x - from.x) * headT;
            const hy = from.y + (to.y - from.y) * headT;
            const tx = from.x + (to.x - from.x) * tailT;
            const ty = from.y + (to.y - from.y) * tailT;

            const fade = Math.sin(headT * Math.PI);
            const alpha = Math.min(0.88, flash.intensity * fade);
            if (alpha < 0.01) continue;

            const grad = ctx.createLinearGradient(tx, ty, hx, hy);
            grad.addColorStop(0, rgba(nodeRgb, 0));
            grad.addColorStop(1, rgba(nodeRgb, alpha));

            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(hx, hy);
            ctx.stroke();
        }

        // 3) Dibujar nodos manteniendo el diseño actual
        for (let i = 0; i < points.length; i++) {
            const p = points[i];

            if (p.isDragging) {
                ctx.fillStyle = rgba(nodeRgb, 1);
                ctx.beginPath();
                ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
                ctx.fill();

                ctx.strokeStyle = rgba(nodeRgb, 0.8);
                ctx.lineWidth = 2;
                ctx.stroke();
            } else {
                const isHovered = i === hoveredIndex;
                const boost = p.highlight;
                const baseAlpha = pulseOpacity * pulseOpacity;
                const radius = 4 + boost * 1.5 + (isHovered ? 0.8 : 0);
                const alpha = Math.min(0.95, baseAlpha + boost * 0.62 + (isHovered ? 0.3 : 0));

                if (boost > 0.12) {
                    ctx.fillStyle = rgba(nodeRgb, boost * 0.18);
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, radius * 1.9, 0, Math.PI * 2);
                    ctx.fill();
                }

                ctx.fillStyle = rgba(nodeRgb, alpha);
                ctx.beginPath();
                ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function animate(now) {
        if (!isInitialized) return;

        if (!lastFrameTime) lastFrameTime = now;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;

        pulseTime += 0.06 * dt;

        updatePoints(dt);
        rebuildGraph();
        draw();

        animationFrameId = requestAnimationFrame(animate);
    }

    // --- Manejo de interacción con nodos y constelaciones ---
    function getPointIndexAtPosition(x, y) {
        let bestIdx = -1;
        let bestDist = CLICK_RADIUS;
        for (let i = points.length - 1; i >= 0; i--) {
            const p = points[i];
            const dist = Math.hypot(p.x - x, p.y - y);
            if (dist <= bestDist) {
                bestDist = dist;
                bestIdx = i;
            }
        }
        return bestIdx;
    }

    function getMousePos(canvas, evt) {
        const rect = canvas.getBoundingClientRect();
        const source = evt.touches && evt.touches[0] ? evt.touches[0] : evt;
        return {
            x: (source.clientX || 0) - rect.left,
            y: (source.clientY || 0) - rect.top
        };
    }

    function startNodeInteraction(idx, pos) {
        clearActiveCluster();

        isDragging = true;
        draggedIndex = idx;
        dragMoved = false;
        dragStartX = pos.x;
        dragStartY = pos.y;
        lastPointerX = pos.x;
        lastPointerY = pos.y;

        // Capturar todo el conjunto conectado al nodo seleccionado antes de moverlo
        activeCluster = findConnectedConstellation(idx);
        activeClusterSet = new Set(activeCluster.map((item) => item.idx));

        const p = points[idx];
        p.isDragging = true;
        p.baseX = p.x;
        p.baseY = p.y;
        p.offX = 0;
        p.offY = 0;
        p.offVx = 0;
        p.offVy = 0;
        p.releaseVx = 0;
        p.releaseVy = 0;
        p.dragVx = 0;
        p.dragVy = 0;

        // Al seleccionar el nodo, todo su conjunto conectado reacciona de inmediato en cascada
        triggerClusterClickWave(activeCluster, 1);
    }

    function beginClusterDragMode() {
        dragMoved = true;

        // Cancelar impulsos de clic pendientes para los miembros del conjunto ahora arrastrado
        scheduledImpulses = scheduledImpulses.filter((item) => !item.fromCluster);

        // Activar seguimiento elástico en todo el conjunto conectado
        for (let i = 1; i < activeCluster.length; i++) {
            const item = activeCluster[i];
            const member = points[item.idx];
            const parent = points[item.parentIdx];
            if (!member || !parent) continue;

            member.inDraggedCluster = true;
            member.baseX = member.x;
            member.baseY = member.y;
            member.followVx = member.offVx * 0.5;
            member.followVy = member.offVy * 0.5;
            member.offX = 0;
            member.offY = 0;
            member.offVx = 0;
            member.offVy = 0;
            member.releaseVx = 0;
            member.releaseVy = 0;
        }
    }

    function endNodeInteraction() {
        if (!isDragging || draggedIndex === -1 || !points[draggedIndex]) return;

        const idx = draggedIndex;
        const p = points[idx];
        p.isDragging = false;

        if (dragMoved) {
            // Al soltar tras mover el conjunto, cada nodo conserva inercia suave y vuelve a su deriva habitual
            p.releaseVx = Math.max(-160, Math.min(160, p.dragVx * 0.35));
            p.releaseVy = Math.max(-160, Math.min(160, p.dragVy * 0.35));

            for (let i = 1; i < activeCluster.length; i++) {
                const member = points[activeCluster[i].idx];
                if (!member) continue;
                member.inDraggedCluster = false;
                member.baseX = member.x;
                member.baseY = member.y;
                member.releaseVx = Math.max(-150, Math.min(150, member.followVx * 0.45));
                member.releaseVy = Math.max(-150, Math.min(150, member.followVy * 0.45));
                member.followVx = 0;
                member.followVy = 0;
            }
        } else {
            // Clic simple: el propio nodo también recibe un pulso orgánico sutil
            const recoilAngle = Math.random() * Math.PI * 2;
            addOffsetVelocity(p, Math.cos(recoilAngle) * 42, Math.sin(recoilAngle) * 42);
        }

        activeCluster = [];
        activeClusterSet.clear();
        isDragging = false;
        draggedIndex = -1;
        dragMoved = false;

        if (currentCanvas) {
            currentCanvas.style.cursor = hoveredIndex !== -1 ? 'grab' : 'default';
        }
    }

    function handleMouseDown(e) {
        if (!currentCanvas || points.length === 0) return;

        const pos = getMousePos(currentCanvas, e);
        const idx = getPointIndexAtPosition(pos.x, pos.y);

        if (idx !== -1) {
            startNodeInteraction(idx, pos);
            currentCanvas.style.cursor = 'grabbing';
            e.preventDefault();
        }
    }

    function handleMouseMove(e) {
        if (!currentCanvas || points.length === 0) return;

        const pos = getMousePos(currentCanvas, e);

        if (isDragging && draggedIndex !== -1 && points[draggedIndex]) {
            const p = points[draggedIndex];
            const dx = pos.x - lastPointerX;
            const dy = pos.y - lastPointerY;
            lastPointerX = pos.x;
            lastPointerY = pos.y;

            if (!dragMoved && Math.hypot(pos.x - dragStartX, pos.y - dragStartY) > 4) {
                beginClusterDragMode();
            }

            p.dragVx = p.dragVx * 0.6 + dx * 60 * 0.4;
            p.dragVy = p.dragVy * 0.6 + dy * 60 * 0.4;

            const clampedX = Math.max(0, Math.min(width, pos.x));
            const clampedY = Math.max(0, Math.min(height, pos.y));
            p.baseX = clampedX;
            p.baseY = clampedY;
            p.x = clampedX;
            p.y = clampedY;
            e.preventDefault();
        } else {
            hoveredIndex = getPointIndexAtPosition(pos.x, pos.y);
            currentCanvas.style.cursor = hoveredIndex !== -1 ? 'grab' : 'default';
        }
    }

    function handleMouseUp(e) {
        if (isDragging && draggedIndex !== -1) {
            endNodeInteraction();
            if (e) e.preventDefault();
        }
    }

    function handleMouseLeave() {
        hoveredIndex = -1;
        if (isDragging && draggedIndex !== -1) {
            endNodeInteraction();
        } else if (currentCanvas) {
            currentCanvas.style.cursor = 'default';
        }
    }

    function handleTouchStart(e) {
        if (!currentCanvas || points.length === 0 || !e.touches[0]) return;

        const pos = getMousePos(currentCanvas, e);
        const idx = getPointIndexAtPosition(pos.x, pos.y);

        if (idx !== -1) {
            startNodeInteraction(idx, pos);
            e.preventDefault();
        }
    }

    function handleTouchMove(e) {
        if (!currentCanvas || !isDragging || draggedIndex === -1 || !e.touches[0]) return;

        e.preventDefault();
        const pos = getMousePos(currentCanvas, e);
        const p = points[draggedIndex];
        if (!p) return;

        const dx = pos.x - lastPointerX;
        const dy = pos.y - lastPointerY;
        lastPointerX = pos.x;
        lastPointerY = pos.y;

        if (!dragMoved && Math.hypot(pos.x - dragStartX, pos.y - dragStartY) > 4) {
            beginClusterDragMode();
        }

        p.dragVx = p.dragVx * 0.6 + dx * 60 * 0.4;
        p.dragVy = p.dragVy * 0.6 + dy * 60 * 0.4;

        const clampedX = Math.max(0, Math.min(width, pos.x));
        const clampedY = Math.max(0, Math.min(height, pos.y));
        p.baseX = clampedX;
        p.baseY = clampedY;
        p.x = clampedX;
        p.y = clampedY;
    }

    function handleTouchEnd(e) {
        if (isDragging && draggedIndex !== -1) {
            endNodeInteraction();
            if (e) e.preventDefault();
        }
    }

    function initNetworkF1() {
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

        currentCanvas = canvas;
        currentCtx = ctx;

        const style = getComputedStyle(document.documentElement);
        nodeRgb = parseHexColor(style.getPropertyValue('--color5'), { r: 255, g: 255, b: 255 });

        points = [];
        scheduledImpulses = [];
        edgeFlashes = [];
        activeCluster = [];
        activeClusterSet.clear();
        pulseTime = 0;
        lastFrameTime = 0;

        canvas.addEventListener('mousedown', handleMouseDown);
        canvas.addEventListener('mousemove', handleMouseMove);
        canvas.addEventListener('mouseup', handleMouseUp);
        canvas.addEventListener('mouseleave', handleMouseLeave);

        canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
        canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
        canvas.addEventListener('touchend', handleTouchEnd, { passive: false });

        resize();

        activeResizeHandler = resize;
        window.addEventListener('resize', activeResizeHandler);

        activePageshowHandler = function (event) {
            if (event.persisted) {
                initNetworkF1();
            }
        };
        window.addEventListener('pageshow', activePageshowHandler);

        isInitialized = true;
        animationFrameId = requestAnimationFrame(animate);
    }

    function cleanupF1() {
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }
        clearActiveCluster();
        isInitialized = false;
        isDragging = false;
        draggedIndex = -1;
        hoveredIndex = -1;
        dragMoved = false;
        scheduledImpulses = [];
        edgeFlashes = [];

        if (activeResizeHandler) {
            window.removeEventListener('resize', activeResizeHandler);
            activeResizeHandler = null;
        }
        if (activePageshowHandler) {
            window.removeEventListener('pageshow', activePageshowHandler);
            activePageshowHandler = null;
        }

        const canvas = currentCanvas || document.getElementById('networkBg');
        if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }
            canvas.style.cursor = 'default';
            canvas.removeEventListener('mousedown', handleMouseDown);
            canvas.removeEventListener('mousemove', handleMouseMove);
            canvas.removeEventListener('mouseup', handleMouseUp);
            canvas.removeEventListener('mouseleave', handleMouseLeave);
            canvas.removeEventListener('touchstart', handleTouchStart);
            canvas.removeEventListener('touchmove', handleTouchMove);
            canvas.removeEventListener('touchend', handleTouchEnd);
        }

        currentCanvas = null;
        currentCtx = null;
        points = [];
        adjacency = [];
        edges = [];
    }

    // Exportar funciones para uso global
    window.initNetworkF1 = initNetworkF1;
    window.cleanupF1 = cleanupF1;
})();
