declare const kettu: {
  postMessage: (m: Row) => void;
  onMessage: (cb: (m: Row) => void) => void;
};
const pending = new Map<number, (m: Row) => void>();
let seq = 0;
kettu.onMessage((m) => {
  pending.get(m.id)?.(m);
  pending.delete(m.id);
});
function call(op: string, key: string, value?: unknown) {
  return new Promise<any>((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error("请求超时"));
    }, 45000);
    pending.set(id, (m) => {
      clearTimeout(timer);
      m.error ? reject(Error(m.error)) : resolve(m.result);
    });
    kettu.postMessage({ id, op, key, value });
  });
}
