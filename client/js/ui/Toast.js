class Toast {
  constructor(containerId = 'toast-container') {
    this.container = document.getElementById(containerId);
    if (this.container) {
      this.container.setAttribute('role', 'status');
      this.container.setAttribute('aria-live', 'polite');
    }
    this._timers = new Set();
    this._toastTimers = new Map();
    
    if (typeof globalEventBus !== 'undefined') {
      this._unsubscribe = globalEventBus.on('toast:show', (data) => this.show(data.message, data.type, data.duration));
    }
  }

  _clearToastTimer(el) {
    const timer = this._toastTimers && this._toastTimers.get(el);
    if (timer) {
      clearTimeout(timer);
      this._timers.delete(timer);
      this._toastTimers.delete(el);
    }
  }

  show(message, type = 'info', duration = 3000) {
    if (!this.container) return;
    while (this.container.children && this.container.children.length >= 4) {
      const oldest = this.container.firstChild;
      this._clearToastTimer(oldest);
      this.container.removeChild(oldest);
    }
    
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const icon = document.createElement('i');
    icon.className = 'toast-icon';
    icon.setAttribute('data-lucide', type === 'error' ? 'circle-alert' : (type === 'success' ? 'circle-check' : (type === 'warning' ? 'triangle-alert' : 'info')));
    const text = document.createElement('span');
    text.className = 'toast-message';
    text.textContent = message;
    toast.appendChild(icon);
    toast.appendChild(text);
    
    this.container.appendChild(toast);
    if (typeof lucide !== 'undefined') lucide.createIcons({ root: toast });
    
    const exitTimer = setTimeout(() => {
      toast.classList.add('toast-exit');
      const removeTimer = setTimeout(() => {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
        this._timers.delete(removeTimer);
        this._toastTimers.delete(toast);
      }, 260);
      this._timers.delete(exitTimer);
      this._timers.add(removeTimer);
      this._toastTimers.set(toast, removeTimer);
    }, duration);
    this._timers.add(exitTimer);
    this._toastTimers.set(toast, exitTimer);
  }

  dispose() {
    if (this._unsubscribe) this._unsubscribe();
    this._unsubscribe = null;
    this._timers.forEach(timer => clearTimeout(timer));
    this._timers.clear();
    if (this._toastTimers) this._toastTimers.clear();
  }
}
