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
      },
    }
  },
})
