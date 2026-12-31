document.addEventListener('DOMContentLoaded', () => {
    const input = document.getElementById('searchInput');
    const form = document.getElementById('redirForm');

    if (!form || !input) {
        console.error('❌ No encontré #redirForm o #searchInput en el DOM');
        return;
    }

    // Normaliza un código para compararlo sin mayúsculas, espacios ni guiones
    function normalizeCode(code) {
        return code.toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    // Distancia de edición que también cuenta letras intercambiadas (s41 -> s14)
    function editDistance(a, b) {
        const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) d[0][j] = j;

        for (let i = 1; i <= a.length; i++) {
            for (let j = 1; j <= b.length; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                    d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
                }
            }
        }
        return d[a.length][b.length];
    }

    // Desempata códigos igual de parecidos: prioriza letras intercambiadas
    // y números cercanos con el mismo prefijo
    function tieBreak(query, candidate) {
        if (query.length === candidate.length) {
            const i = [...query].findIndex((char, idx) => char !== candidate[idx]);
            const swapped = query.slice(0, i) + query[i + 1] + query[i] + query.slice(i + 2);
            if (swapped === candidate) return 0;
        }

        if (candidate.includes(query)) return 0.05;

        const a = query.match(/^(.*?)(\d+)$/);
        const b = candidate.match(/^(.*?)(\d+)$/);
        if (a && b && a[1] === b[1]) {
            const gap = Math.abs(Number(a[2]) - Number(b[2]));
            return 0.1 + Math.min(gap, 80) / 100;
        }
        return 0.95;
    }

    // Busca los códigos más parecidos al que se ingresó
    function findRelatedCodes(input) {
        const query = normalizeCode(input);
        if (!query || query.length > 30) return [];

        const maxDistance = query.length <= 4 ? 1 : 2;
        const matches = [];

        validCodes.forEach((code) => {
            const candidate = normalizeCode(code);
            const distance = editDistance(query, candidate);
            let score;

            if (distance === 0) {
                score = 0;
            } else if (query.length >= 2 && candidate.startsWith(query)) {
                score = 1 + (candidate.length - query.length) / 10;
            } else if (query.length >= 2 && distance <= maxDistance) {
                score = 2 + distance + tieBreak(query, candidate);
            } else if (query.length >= 3 && candidate.includes(query)) {
                score = 4 + (candidate.length - query.length) / 10;
            } else if (candidate.length >= 3 && query.includes(candidate)) {
                score = 5 + (query.length - candidate.length) / 10;
            } else {
                return;
            }

            matches.push({ code, score });
        });

        matches.sort((a, b) => a.score - b.score ||
            a.code.localeCompare(b.code, undefined, { numeric: true }));

        return matches.slice(0, 5).map((match) => match.code);
    }

    // Función para mostrar mensaje de error
    function showError(message, suggestions = []) {
        // Remover mensaje de error existente si hay uno
        const existingError = document.querySelector('.error-message');
        if (existingError) {
            existingError.remove();
        }

        // Crear elemento para el mensaje de error
        const errorDiv = document.createElement('div');
        errorDiv.className = 'error-message';
        errorDiv.style.color = 'red';
        errorDiv.style.marginTop = '5px';
        errorDiv.style.fontSize = '14px';
        errorDiv.setAttribute('role', 'alert');
        errorDiv.textContent = message;

        if (suggestions.length > 0) {
            const box = document.createElement('div');
            box.className = 'code-suggestions';

            const title = document.createElement('p');
            title.className = 'code-suggestions-title';
            title.textContent = '¿Quisiste decir?';
            box.appendChild(title);

            const list = document.createElement('div');
            list.className = 'code-suggestions-list';
            suggestions.forEach((code) => {
                const link = document.createElement('a');
                link.className = 'code-suggestion';
                link.href = `html/${code}.html`;
                link.textContent = code;
                list.appendChild(link);
            });
            box.appendChild(list);
            errorDiv.appendChild(box);
        }

        // Insertar el mensaje después del input
        const inputGroup = input.parentElement;
        inputGroup.parentElement.insertBefore(errorDiv, inputGroup.nextSibling);

        // Agregar evento click al input para remover el mensaje
        input.addEventListener('click', function removeError() {
            errorDiv.remove();
            input.removeEventListener('click', removeError);
        }, { once: true });
    }

    // Interceptar el envío del formulario
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        const codigo = input.value.trim();

        if (!codigo) {
            showError('Por favor, ingrese un código.');
            return;
        }

        // Verificar si el código existe
        if (validCodes.includes(codigo)) {
            // Deja ver la onda del fondo antes de abrir la carta
            window.setTimeout(() => {
                window.location.href = `html/${codigo}.html`;
            }, 700);
        } else {
            showError('Código no encontrado.', findRelatedCodes(codigo));
        }
    });
}); 