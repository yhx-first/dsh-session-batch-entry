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
    // 用 DOM 注入 + 定时 ensure，因为 DSH 的该区域没有公开的 header action slot。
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

    // 以「会话批量管理」的 /api/sessions 为准：把列表里的每个未归档会话
    // 补进左侧会话树（会话列表快照的 workspace.sessionIds），并让 DSH 的
    // subagent/side 可见性过滤放行这些被测条目。
    function installSidebarSync(ctx) {
      if (typeof window === 'undefined' || typeof fetch !== 'function') return () => {}
      const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
      const sync = async () => {
        try {
          const r = await fetch('http://127.0.0.1:18765/api/sessions')
          const d = await r.json()
          if (!d || !Array.isArray(d.items)) return
          const wanted = d.items.filter((it) => !it.archived)
          const sesSvc = ctx.get('sessions')
          const wsSvc = ctx.get('workspaces')
          if (!sesSvc || !wsSvc || !sesSvc.list || !wsSvc.list) return
          const sl = sesSvc.list.getSnapshot()
          const byId = { ...sl.byId }
          let changed = false
          for (const it of wanted) {
            const row = byId[it.id]
            if (row && (row.origin === 'subagent' || row.origin === 'side')) {
              byId[it.id] = { ...row, origin: undefined }
              changed = true
            }
          }
          if (changed) sesSvc.list.set({ ...sl, byId })
          const wl = wsSvc.list
          const snap = wl.getSnapshot()
          for (const it of wanted) {
            if (!byId[it.id]) continue
            const owner = (snap.items || []).find((w) => norm(w.path) === norm(it.cwd))
            if (owner && !owner.sessionIds.includes(it.id)) {
              wl.upsertView({ ...owner, sessionIds: [...owner.sessionIds, it.id] })
            }
          }
          // 兜底：DSH 的会话可见性过滤把 subagent 类型直接排掉，
          // 这里按「会话批量管理」的未归档列表补齐缺失的左侧会话行。
          try {
            const tree = document.querySelector('[role="tree"][aria-label="会话"]')
            if (tree) {
              const wantedIds = new Set(wanted.map((it) => it.id))
              for (const el of Array.from(document.querySelectorAll('[data-session-sync-row]'))) el.remove()
              for (const it of wanted) {
                if (!wantedIds.has(it.id)) continue
                if (Array.from(document.querySelectorAll('[data-row-key="session:' + it.id + '"]')).some((e) => !e.hasAttribute('data-session-sync-row'))) continue
                const samples = Array.from(tree.querySelectorAll('[role="treeitem"]')).filter((e) => !e.hasAttribute('data-session-sync-row'))
                const sample = samples[samples.length - 1]
                if (!sample) continue
                const clone = sample.cloneNode(true)
                clone.setAttribute('data-row-key', 'session:' + it.id)
                clone.setAttribute('data-session-sync-row', it.id)
                clone.setAttribute('aria-selected', 'false')
                clone.classList.remove('wnFoaW_selected', 'dsm-row-active')
                clone.querySelectorAll('[class*="_rowActions"]').forEach((e) => e.remove())
                const travel = clone.querySelector('[class*="_travel"]')
                if (travel) travel.textContent = it.title || '(无标题)'
                const ts = clone.querySelector('[class*="_timestamp"]')
                if (ts) ts.textContent = ''
                tree.appendChild(clone)
              }
            }
          } catch (e) {}
        } catch (e) {}
      }
      sync()
      const timer = window.setInterval(sync, 2000)
      return () => window.clearInterval(timer)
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
        if (typeof ctx.effect === 'function') ctx.effect(() => installSidebarSync(ctx), 'dsh-session-batch-entry: sidebar sync')
        else installSidebarSync(ctx)
      },
    }
  },
})
