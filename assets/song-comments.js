function songComments(song, title) {
  function node(tag, text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }
  const panel = node('details');
  panel.className = 'song-comments';
  const summary = node('summary', 'Comments / Comentarios');
  summary.setAttribute('aria-label', summary.textContent + ' — ' + title);
  const form = node('form');
  function field(tag, caption, max) {
    const label = node('label', caption);
    const input = node(tag);
    input.required = true;
    input.maxLength = max;
    label.append(input);
    form.append(label);
    return input;
  }
  const name = field('input', 'Display name / Apodo', 40);
  name.autocomplete = 'nickname';
  const message = field('textarea', 'Your comment / Tu comentario', 500);
  message.rows = 3;
  const send = node('button', 'Post / Publicar');
  send.type = 'submit';
  const feedback = node('div');
  feedback.setAttribute('role', 'status');
  form.append(send, feedback);
  const status = node('div');
  status.setAttribute('role', 'status');
  const list = node('ul');
  const more = node('button');
  more.type = 'button';
  more.hidden = true;
  panel.append(summary, form, status, list, more);
  const url = '/api/song-comments?song=' + encodeURIComponent(song);
  let before = null;
  let loaded = false;
  let busy = false;
  const seen = new Set();
  function render(comment, first) {
    if (seen.has(comment.id)) return;
    seen.add(comment.id);
    const item = node('li');
    item.append(node('strong', comment.name), node('div', comment.message));
    if (first) list.prepend(item);
    else list.append(item);
  }
  async function read() {
    if (busy) return;
    busy = true;
    more.hidden = true;
    status.textContent = 'Loading… / Cargando…';
    try {
      const response = await fetch(url + (before ? '&before=' + before : ''));
      if (!response.ok) throw Error();
      const data = await response.json();
      data.comments.forEach(comment => render(comment, false));
      if (data.comments.length) before = data.comments[data.comments.length - 1].id;
      loaded = true;
      status.textContent = seen.size ? '' : 'Be the first to comment. / Deja el primer comentario.';
      more.hidden = !data.more;
      more.textContent = 'Older comments / Comentarios anteriores';
    } catch {
      status.textContent = 'Comments unavailable. / No se pudieron cargar los comentarios.';
      more.textContent = 'Retry / Reintentar';
      more.hidden = false;
    } finally { busy = false; }
  }
  more.onclick = read;
  panel.ontoggle = () => { if (panel.open && !loaded) read(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (send.disabled) return;
    if (!name.value.trim() || !message.value.trim()) {
      feedback.textContent = 'Enter a name and comment. / Escribe tu apodo y comentario.';
      return;
    }
    send.disabled = true;
    message.readOnly = name.readOnly = true;
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.value.trim(), message: message.value.trim() }) });
      if (response.status === 429) {
        feedback.textContent = 'Wait 30 seconds between comments. / Espera 30 segundos entre comentarios.';
        return;
      }
      if (!response.ok) throw Error();
      const { comment } = await response.json();
      render(comment, true);
      if (loaded) status.textContent = '';
      message.value = '';
      feedback.textContent = 'Posted. / Publicado.';
    } catch {
      feedback.textContent = 'Couldn’t post. Try again. / No se pudo publicar. Inténtalo de nuevo.';
    } finally {
      send.disabled = message.readOnly = name.readOnly = false;
    }
  };
  return panel;
}
