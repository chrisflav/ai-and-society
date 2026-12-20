// A minimal stand-in for the browser DOM, just enough to build the charts of web/js/charts.mjs
// in Node without dependencies: elements with attributes, children, text, classes, events and
// simple selectors (".class", "#id", "tag", "[attr]", "[attr=value]").

class Element {
  constructor(localName, ownerDocument) {
    this.localName = localName;
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.style = {};
    this.text = "";
    this.offsetWidth = 100;
    this.classList = {
      add: (...names) => this.setAttribute("class", [...new Set([...this.classNames(), ...names])].join(" ")),
      contains: (name) => this.classNames().includes(name),
    };
  }

  classNames() { return (this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean); }
  get id() { return this.getAttribute("id") ?? ""; }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  hasAttribute(k) { return this.attributes.has(k); }
  removeAttribute(k) { this.attributes.delete(k); }
  get hidden() { return this.hasAttribute("hidden"); }
  set hidden(v) { if (v) this.setAttribute("hidden", ""); else this.removeAttribute("hidden"); }

  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.replaceChildren(); this.text = String(v); }

  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, ref) {
    child.remove();
    const i = ref ? this.children.indexOf(ref) : -1;
    this.children.splice(i < 0 ? this.children.length : i, 0, child);
    child.parentNode = this;
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  replaceChildren(...nodes) {
    for (const c of [...this.children]) c.remove();
    this.text = "";
    for (const n of nodes) this.appendChild(n);
  }
  contains(node) {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  matches(selector) {
    const m = selector.match(/^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/);
    if (m) return m[2] === undefined ? this.hasAttribute(m[1]) : this.getAttribute(m[1]) === m[2];
    if (selector.startsWith(".")) return this.classNames().includes(selector.slice(1));
    if (selector.startsWith("#")) return this.id === selector.slice(1);
    return this.localName === selector;
  }
  querySelectorAll(selector) {
    return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatchEvent(event) {
    event.target ??= this;
    for (const fn of this.listeners[event.type] ?? []) fn(event);
  }
  click() { this.dispatchEvent({ type: "click" }); }
  focus() {
    this.ownerDocument.activeElement = this;
    this.dispatchEvent({ type: "focus" });
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 300 }; }
}

/** Install a fresh fake `document` as a global and return it. */
export function installFakeDom() {
  const document = {
    activeElement: null,
    listeners: {},
    createElement: (name) => new Element(name, document),
    createElementNS: (_ns, name) => new Element(name, document),
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
  };
  document.body = document.createElement("body");
  globalThis.document = document;
  return document;
}
