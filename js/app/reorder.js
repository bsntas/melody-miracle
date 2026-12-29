// ─── App: reordering the bhajans of a session ───────────────────────────────
// By dragging an entry's handle, or with the handle focused, the up and down arrows.
// The same for a live session and a saved one.

const _isGanesha = e => (e.bhajan_deity || '').split(/[,/]/).some(d => d.trim().toLowerCase() === 'ganesha');

export class ReorderPart {
  _dragHandleHTML(title) {
    return `<button type="button" class="drag-handle" aria-label="Move ${title}" aria-keyshortcuts="ArrowUp ArrowDown" title="Drag, or press ↑ or ↓, to reorder">⠿</button>`;
  }

  // Listens on `box`, which stays while its content is redrawn, so bind it once.
  // list(): the entries now; save(entries): store the new order and redraw; done(): a drag ended.
  _bindReorder(box, { list, save, done }) {
    let src = null, over = null;
    const rows = () => [...box.querySelectorAll('.session-bhajan-entry[data-entry-id]')];
    const clear = () => rows().forEach(r => r.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));

    // Put an entry before another, or last. Returns whether it moved.
    const move = (id, beforeId) => {
      const now = list(), entry = now.find(e => e.id === id);
      if (!entry) return false;
      const next = now.filter(e => e !== entry);
      const at = next.findIndex(e => e.id === beforeId);
      next.splice(at < 0 ? next.length : at, 0, entry);
      if (next.every((e, i) => e === now[i])) return false;
      // Without a Ganesha bhajan in the session, any may be first
      if (next[0] === entry && !_isGanesha(entry) && next.some(_isGanesha)) {
        this._toast('Only a Ganesh bhajan can be first', 'warn');
        return false;
      }
      save(next);
      return true;
    };

    const onMove = e => {
      if (!src) return;
      e.preventDefault();
      const others = rows().filter(r => r !== src);
      const newOver = others.find(r => {
        const { top, height } = r.getBoundingClientRect();
        return e.clientY < top + height / 2;
      }) || null;
      if (newOver === over) return;
      clear();
      src.classList.add('dragging');
      over = newOver;
      if (over) over.classList.add('drag-over-above');
      else others.at(-1)?.classList.add('drag-over-below');
    };
    const end = commit => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', drop);
      document.removeEventListener('pointercancel', cancel);
      if (!src) return;
      const id = src.dataset.entryId, beforeId = over?.dataset.entryId;
      clear();
      src = over = null;
      if (done) setTimeout(done, 0);
      if (commit) move(id, beforeId);
    };
    const drop = () => end(true);
    const cancel = () => end(false);

    box.addEventListener('pointerdown', e => {
      if (!e.target.closest('.drag-handle') || e.button > 0) return;
      e.preventDefault();
      src = e.target.closest('.session-bhajan-entry');
      if (!src) return;
      src.classList.add('dragging');
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', drop);
      document.addEventListener('pointercancel', cancel);
    }, { passive: false });

    box.addEventListener('keydown', e => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      const handle = e.target.closest('.drag-handle');
      if (!step || !handle || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); // no scrolling, even at either end
      const id = handle.closest('.session-bhajan-entry').dataset.entryId;
      const now = list(), at = now.findIndex(x => x.id === id);
      if (at < 0 || !now[at + step]) return;
      if (!move(id, now[step < 0 ? at - 1 : at + 2]?.id)) return;
      const row = rows().find(r => r.dataset.entryId === id);
      document.getElementById('sr-status').textContent = `Moved to position ${row?.querySelector('.entry-num').textContent}`;
    });
  }

  // Redrawing replaces the handles: call before, and what it returns after, to leave
  // the focus on the one that had it
  _keepHandleFocus(box) {
    const at = document.activeElement;
    const id = box.contains(at) && at.matches('.drag-handle') && at.closest('.session-bhajan-entry').dataset.entryId;
    return () => {
      if (id) [...box.querySelectorAll('.session-bhajan-entry')].find(r => r.dataset.entryId === id)?.querySelector('.drag-handle')?.focus();
    };
  }
}
