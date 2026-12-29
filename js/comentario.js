// js/comentario.js
document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('commentForm');
    const input = document.getElementById('commentInput');
    const website = document.getElementById('commentWebsite');
    const button = document.getElementById('commentSubmit');
    const status = document.getElementById('commentStatus');

    function showStatus(message, type) {
        status.textContent = message;
        status.className = `comment-status ${type}`;
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (button.disabled) return;

        const comment = input.value.trim();
        if (!comment) {
            showStatus('Escribe algo antes de enviar.', 'error');
            return;
        }

        button.disabled = true;
        showStatus('Enviando...', '');

        try {
            const response = await fetch('/.netlify/functions/comment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ comment, website: website.value }),
            });
            const data = await response.json();
            if (!response.ok || !data.ok) throw new Error('No se pudo guardar');

            input.value = '';
            showStatus('¡Gracias por tu comentario! ♡', 'success');
        } catch (error) {
            showStatus('No se pudo enviar. Inténtalo de nuevo.', 'error');
        } finally {
            button.disabled = false;
        }
    });
});
