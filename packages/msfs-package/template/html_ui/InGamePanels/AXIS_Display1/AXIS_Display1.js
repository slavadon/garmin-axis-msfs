class AxisDisplayPanel1 extends HTMLElement {
  constructor() {
    super();
    this._unmount = null;
  }

  connectedCallback() {
    var container = this.querySelector('#axis-panel-root');
    if (container && window.GarminAxisUI && typeof window.GarminAxisUI.mountAxisPanel === 'function') {
      this._unmount = window.GarminAxisUI.mountAxisPanel({
        container: container,
        displayId: 'GDU1',
        wsUrl: 'ws://127.0.0.1:18116/ws',
        showVirtualBezel: true,
      });
    }
  }

  disconnectedCallback() {
    if (typeof this._unmount === 'function') {
      this._unmount();
      this._unmount = null;
    }
  }
}

window.customElements.define('axis-display-panel-1', AxisDisplayPanel1);
checkAutoload();
