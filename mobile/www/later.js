// Changes made while the PC can't be reached (Daily register, Bills): kept on this phone, sent in order
// when the PC is back. Exposes window.DWLater(key, { lists, seen }).
//   lists: the parts of the register that hold { id } (services, paid…). Something added here gets a made-up
//          id; when the PC adds it, the later changes are pointed at the PC's id.
//   seen(h, e): was this change already made there? Asked when an answer got lost, and for bills someone else paid.
(function () {
  window.DWLater = function (key, { lists, seen }) {
    const read = () => { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
    const write = (q) => { try { localStorage.setItem(key, JSON.stringify(q)); } catch {} };
    const ids = (h) => new Set(lists.flatMap((l) => (h?.[l] || []).map((x) => x.id)));
    const added = (before, h) => { const had = ids(before); return lists.map((l) => (h?.[l] || []).filter((x) => !had.has(x.id)).at(-1)?.id).find(Boolean); };
    let busy = null;
    const mine = (pc) => read().filter((e) => !e.pc || e.pc === pc);

    /** e: { op, tmp (the id given here), pc (which PC's register), was (what `seen` needs) } */
    function add(e) { write([...read(), { ...e, k: Math.random().toString(36).slice(2, 10) }].slice(-500)); }
    const drop = (k) => write(read().filter((e) => e.k !== k));

    /** Sends what waits for this PC. ask(op) answers with its register. Resolves { h, sent, lost } or throws when it's away. */
    function flush(pc, ask, state) {
      return (busy ||= (async () => {
        let h = await state(), sent = 0, lost = 0;
        for (let e; (e = mine(pc)[0]);) {
          if (seen(h, e)) { drop(e.k); sent++; continue; }
          write(read().map((x) => (x.k === e.k ? { ...x, tried: true } : x)));
          let a;
          try { a = await ask(e.op); } catch (x) {
            if (!x.h) throw x; // no answer: try again next time
            drop(e.k); lost++; h = x.h; continue; // the PC said no (someone removed it there)
          }
          const id = e.tmp && added(h, a.h);
          h = a.h; sent++;
          write(read().filter((x) => x.k !== e.k).map((x) => {
            if (!id) return x;
            const op = { ...x.op };
            for (const f of ['id', 'sid']) if (op[f] === e.tmp) op[f] = id;
            return { ...x, op };
          }));
        }
        return { h, sent, lost };
      })().finally(() => { busy = null; }));
    }
    return { add, flush, count: (pc) => (pc == null ? read().length : mine(pc).length) };
  };
})();
