window.__ModuleLoader__.load({
  id: 'dsh-session-batch-entry',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'session-batch-entry'
    const MANAGER_URL = 'http://127.0.0.1:18765/'

    function openManager(ctx) {
      try { ctx.layout.openRightbar(true, false) } catch (e) { logError(e) }
      try { ctx.sidebarRight.openTab('browser', { params: { url: MANAGER_URL } }) } catch (e) { logError(e) }
    }

    function logError(e) {
      try { console.error('[dsh-session-batch-entry]', e) } catch (_e) {}
    }

    function EntryIcon({ size }) {
      const s = Number(size) || 18
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }),
        h('path', { d: 'M7 9h10M7 13h10M7 17h6' }))
    }

    // 在左侧「会话」标题栏的搜索/视图/添加按钮旁插入一个独立的刷新按钮。
    function installSidebarRefreshButton() {
      if (typeof document === 'undefined') return () => {}
      const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-4L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L20 15"/><path d="M20 20v-5h-5"/></svg>'
      const ensure = () => {
        const header = document.querySelector('[data-sidebar-workspace-header]')
        if (!header) return
        const plus = Array.from(header.querySelectorAll('button')).find((b) => (b.getAttribute('aria-label') || '').includes('添加工作区'))
        const actions = (plus && plus.parentElement) || header.lastElementChild
        if (!actions || actions.querySelector('[data-session-refresh-btn]')) return
        const template = actions.querySelector('button')
        const btn = document.createElement('button')
        btn.type = 'button'
        if (template) btn.className = template.className
        btn.dataset.sessionRefreshBtn = '1'
        btn.setAttribute('aria-label', '刷新会话列表')
        btn.setAttribute('title', '刷新会话列表')
        btn.style.flex = '0 0 auto'
        btn.innerHTML = ICON
        btn.addEventListener('click', () => {
          btn.disabled = true
          btn.style.opacity = '0.5'
          window.location.reload()
        })
        actions.insertBefore(btn, actions.firstChild)
      }
      ensure()
      const observer = new MutationObserver(ensure)
      observer.observe(document.body, { childList: true, subtree: true })
      const timer = window.setInterval(ensure, 800)
      return () => {
        observer.disconnect()
        window.clearInterval(timer)
        document.querySelectorAll('[data-session-refresh-btn]').forEach((el) => el.remove())
      }
    }

    return {
      inject: ['slots', 'layout', 'sidebarRight'],
      apply(ctx) {
        function EntryPage() {
          React.useEffect(() => {
            try { ctx.layout.selectPanel(null) } catch (_e) {}
            // 回到对话后右侧边栏的 Session surface 才会重新挂载，稍后一帧再打开浏览器。
            window.setTimeout(() => openManager(ctx), 200)
          }, [])
          return h('div', { style: { padding: '24px', color: 'var(--dsw-alias-label-primary)' } }, '正在打开会话批量管理…')
        }
        ctx.slots.inject('main', function* () {
          yield ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            label: '会话批量管理',
          }, EntryPage)
        })
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 24,
          label: () => '会话批量管理',
        }, EntryIcon))
        if (typeof ctx.effect === 'function') ctx.effect(() => installSidebarRefreshButton(), 'dsh-session-batch-entry: sidebar refresh button')
        else installSidebarRefreshButton()
      },
    }
  },
})
