const { contextBridge, ipcRenderer } = require("electron");
const _ls = {};
const _ls2 = {};
function bind(handlers, ipcOn, ipcOff) {
  return {
    send: (ch, ...args) => ipcRenderer.send(ch, ...args),
    invoke: (ch, ...args) => ipcRenderer.invoke(ch, ...args),
    on: (ch, cb) => {
      const w = (_e, ...args) => cb(...args);
      (handlers[ch] = handlers[ch] || []).push([cb, w]);
      ipcOn(ch, w);
    },
    off: (ch, cb) => {
      const arr = handlers[ch] || [];
      const i = arr.findIndex(x => x[0] === cb);
      if (i >= 0) {
        ipcOff(ch, arr[i][1]);
        arr.splice(i, 1);
      }
    },
  };
}
contextBridge.exposeInMainWorld("dgb", bind(_ls, (ch, w) => ipcRenderer.on(ch, w), (ch, w) => ipcRenderer.removeListener(ch, w)));
contextBridge.exposeInMainWorld("__dgbExt", bind(_ls2, (ch, w) => ipcRenderer.on("ext:" + ch, w), (ch, w) => ipcRenderer.removeListener("ext:" + ch, w)));
