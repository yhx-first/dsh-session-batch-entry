window.__ModuleLoader__.load({
  id: 'dsh-session-batch-entry',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'session-batch-entry'
    const MANAGER_URL = 'http://127.0.0.1:18765/'
    const DEFAULT_WORKSPACE_NAME = 'dsh-test'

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
        // DSH 刷新页面后，右侧「会话批量管理」浏览器标签会停在「上次打开」占位页；
        // 不点「恢复页面」里面页面不会加载，10 秒自动刷新也就不会跑。这里自动点它。
        try {
          const restore = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '恢复页面' && !b.dataset.sbmAutoClicked)
          if (restore) {
            restore.dataset.sbmAutoClicked = '1'
            restore.click()
            return
          }
        } catch (e) {}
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
          try {
            if (typeof window.__dshSessionBatchRefresh === 'function') window.__dshSessionBatchRefresh()
            if (typeof window.__dshSessionBatchRefreshView === 'function') window.__dshSessionBatchRefreshView()
            if (typeof window.__dshSessionBatchRefreshLeftOrder === 'function') window.__dshSessionBatchRefreshLeftOrder()
            for (const frame of document.querySelectorAll('iframe, webview')) {
              try { if ((frame.src || '').includes('18765') && typeof frame.reload === 'function') frame.reload() } catch (e) {}
            }
          } catch (e) { logError(e) }
          window.setTimeout(() => { btn.disabled = false; btn.style.opacity = '' }, 600)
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
      // 用户要求：douyin- 开头的会话（douyin-dm-*、douyin-video-* 等）不在左侧会话栏显示。
      // 注意 dsh-douyin-life 不是 douyin- 开头，保留显示。
      const isHiddenTitle = (title) => /^douyin-/i.test(String(title || '').trim())
      const rowHidden = (row) => !!row && isHiddenTitle(row.title || row.displayTitle)
      let wanted = []
      let deleted = new Set()
      let applying = false
      let origListSet = null
      // 以管理页为准修补 DSH 的会话列表快照：放行 subagent/side、补齐缺失行、
      // 把有标题的会话 id 纳入可见列表。纯函数、幂等。
      const patchSnapshot = (sl) => {
        const byId = { ...sl.byId }
        let changed = false
        // Host 快照里已有的 douyin- 行标成 side，让 DSH 的会话树过滤掉它们；
        // 只改客户端内存里的快照，管理页（独立 iframe/API）仍然显示和管理这些会话。
        for (const id of Object.keys(byId)) {
          const row = byId[id]
          if (rowHidden(row) && row.origin !== 'side' && row.origin !== 'subagent') {
            byId[id] = { ...row, origin: 'side' }
            changed = true
          }
        }
        for (const it of wanted) {
          if (deleted.has(it.id)) continue
          const row = byId[it.id]
          if (row && (row.origin === 'subagent' || row.origin === 'side')) {
            byId[it.id] = { ...row, origin: undefined }
            changed = true
          }
        }
        // DSH Host 的 session/list 快照不包含外部进程新写的会话；以管理页为准，
        // 给缺失项补最小可用的行摘要，至少让左侧能显示出来。
        const missingWanted = wanted.filter((it) => !deleted.has(it.id) && !byId[it.id])
        for (const it of missingWanted) {
          byId[it.id] = { id: it.id, title: it.title, displayTitle: it.title, cwd: it.cwd, running: false, retainedBy: {}, blank: false, updatedAt: Number(it.updatedAt) || Date.now(), formatStatus: 'current' }
          changed = true
        }
        // 只剔除确实已删除（回收站/彻底删除）的 id；刚创建、接口尚未刷新到的
        // 新会话不能被误删，否则新会话会显示「选择工作区」。
        const nextIds = sl.ids.filter((id) => !deleted.has(id) && !rowHidden(byId[id]))
        if (nextIds.length !== sl.ids.length) changed = true
        // 关键：byId 里有行但 ids 里没有的（Host 把外部/side 会话移出列表）也要补回，
        // 否则它会反复出现又消失。
        const seen = new Set(nextIds)
        for (const it of wanted) {
          if (deleted.has(it.id) || seen.has(it.id) || !byId[it.id]) continue
          nextIds.push(it.id)
          seen.add(it.id)
          changed = true
        }
        return changed ? { ...sl, byId, ids: nextIds } : sl
      }
      const applyWanted = () => {
        if (applying) return
        const sesSvc = ctx.get('sessions')
        const wsSvc = ctx.get('workspaces')
        if (!sesSvc || !wsSvc || !sesSvc.list || !wsSvc.list) return
        applying = true
        try {
          // 关键：包装 Host 的 list.set。Host 每次 projectList 重建快照时，先同步
          // 打补丁再通知 UI，避免「Host 覆盖 -> UI 先渲染缺行 -> 1.5s 后补回」的闪烁。
          if (!origListSet && typeof sesSvc.list.set === 'function') {
            try {
              const orig = sesSvc.list.set.bind(sesSvc.list)
              sesSvc.list.set = (next) => orig(patchSnapshot(next))
              origListSet = orig
            } catch (_e) { origListSet = null }
          }
          const sl = sesSvc.list.getSnapshot()
          const patched = patchSnapshot(sl)
          if (patched !== sl) {
            if (origListSet) origListSet(patched)
            else sesSvc.list.set(patched)
          }
          const byId = (patched && patched.byId) || sl.byId
          const wl = wsSvc.list
          const snapAll = wl.getSnapshot()
          for (const w of snapAll.items || []) {
            const ids = w.sessionIds.filter((id) => !deleted.has(id))
            if (ids.length !== w.sessionIds.length) wl.upsertView({ ...w, sessionIds: ids })
          }
          // 归档状态交给 DSH 的「视图选项」控制：这里只剔除真正删除的 id，
          // 不再强行取消归档，否则「隐藏已归档/仅显示已归档」会失效。
          const keepArch = snapAll.archivedSessionIds.filter((id) => !deleted.has(id))
          if (keepArch.length !== snapAll.archivedSessionIds.length && typeof wl.replaceArchived === 'function') wl.replaceArchived(keepArch)
          for (const it of wanted) {
            if (!byId[it.id]) continue
            const snap = wl.getSnapshot()
            const owner = (snap.items || []).find((w) => norm(w.path) === norm(it.cwd))
            if (owner && !owner.sessionIds.includes(it.id)) {
              wl.upsertView({ ...owner, sessionIds: [...owner.sessionIds, it.id] })
            }
          }
        } finally { applying = false }
      }
      const sync = async () => {
        try {
          // exclude=douyin-：让服务端直接跳过隐藏会话，不再把它们的完整数据传过来。
          const r = await fetch('http://127.0.0.1:18765/api/sessions?exclude=douyin-')
          const d = await r.json()
          if (!d || !Array.isArray(d.items)) return
          // deletedIds 里可能有被「彻底删除」后又被外部进程用同一个 id 重建的会话
          // （douyin-dm-100793188794 就是）；管理页 items 里还在显示的不能算已删除，
          // 否则它会在右侧显示、左侧被误杀。
          const liveIds = new Set(d.items.map(it => it.id))
          deleted = new Set((Array.isArray(d.deletedIds) ? d.deletedIds : []).filter(id => !liveIds.has(id)))
          // 以管理页「全部」为基准：未归档和已归档的有标题会话都同步左侧；
          // 未命名（无标题）会话仍按之前要求隐藏。
          wanted = d.items.filter((it) => !it.missing && String(it.title || '').trim().length > 0 && !isHiddenTitle(it.title))
          applyWanted()
        } catch (e) {}
      }
      // 读取左侧会话树 DOM 的真实显示顺序，发给 /api/left-order，让右侧管理页按它排序。
      let lastLeftOrder = ''
      const syncLeftOrder = async () => {
        try {
          const ids = Array.from(document.querySelectorAll('[data-row-key^="session:"]'))
            .filter((el) => !(el.textContent || '').trim().startsWith('新会话'))
            .map((el) => String(el.getAttribute('data-row-key') || '').slice(8))
            .filter(Boolean)
          if (!ids.length) return
          const stamp = ids.join('|')
          const changed = stamp !== lastLeftOrder
          const first = lastLeftOrder === ''
          const r = await fetch('http://127.0.0.1:18765/api/left-order', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids })
          })
          if (!r.ok) return
          lastLeftOrder = stamp
          // 首次上报和未变化时都不要刷新右侧 iframe，避免抢焦点影响「新会话」点击。
          if (first || !changed) return
          // 左侧顺序变化时不再整页 reload 管理页（会白屏闪一下、底部横条跟着闪），
          // 改为通知管理页局部重新拉取并重排表格。
          for (const frame of document.querySelectorAll('iframe, webview')) {
            try {
              if ((frame.src || '').includes('18765') && frame.contentWindow) {
                frame.contentWindow.postMessage({ type: 'sbm-left-order-changed' }, '*')
              }
            } catch (e) {}
          }
        } catch (e) {}
      }
      sync()
      syncLeftOrder()
      try { window.__dshSessionBatchRefresh = sync } catch (e) {}
      try { window.__dshSessionBatchRefreshLeftOrder = syncLeftOrder } catch (e) {}
      const timer = window.setInterval(sync, 1500)
      const orderTimer = window.setInterval(syncLeftOrder, 700)
      let unsub = null
      try {
        const sesSvc = ctx.get('sessions')
        if (sesSvc && sesSvc.list && sesSvc.list.subscribe) unsub = sesSvc.list.subscribe(() => { applyWanted() })
      } catch (e) {}
      return () => {
        window.clearInterval(timer)
        window.clearInterval(orderTimer)
        if (unsub) unsub()
        if (origListSet) {
          try { const sesSvc = ctx.get('sessions'); if (sesSvc && sesSvc.list) sesSvc.list.set = origListSet } catch (_e) {}
          origListSet = null
        }
        try { if (window.__dshSessionBatchRefresh === sync) delete window.__dshSessionBatchRefresh } catch (e) {}
        try { if (window.__dshSessionBatchRefreshLeftOrder === syncLeftOrder) delete window.__dshSessionBatchRefreshLeftOrder } catch (e) {}
      }
    }

    // 新会话默认工作区：用户没有明确指定工作区时，固定先选 dsh-test。
    // 工作区行上的「新建会话」会显式传 workspaceId，仍然尊重该选择。
    function installDefaultWorkspace(ctx) {
      let ui
      try { ui = ctx.get('uiWorkspace') } catch (e) { return () => {} }
      if (!ui || typeof ui.startSession !== 'function') return () => {}
      const original = ui.startSession
      if (original.__sbmDefaultWorkspace) return () => {}
      const wrapped = function (workspaceId, options) {
        if (workspaceId === undefined) {
          try {
            const snap = ctx.get('workspaces').list.getSnapshot()
            const hit = (snap.items || []).find((w) => String(w.path || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop().toLowerCase() === DEFAULT_WORKSPACE_NAME)
            if (hit) workspaceId = hit.workspaceId
          } catch (e) {}
        }
        return original.call(this, workspaceId, options)
      }
      wrapped.__sbmDefaultWorkspace = true
      try { ui.startSession = wrapped } catch (e) { return () => {} }
      return () => { if (ui.startSession === wrapped) ui.startSession = original }
    }

    // 管理页「全部 / 在侧边栏 / 已归档」与左侧「视图选项」双向同步。
    function installViewFilterSync(ctx) {
      if (typeof window === 'undefined' || typeof fetch !== 'function') return () => {}
      const toDsh = { all: 'show', visible: 'default', archived: 'only' }
      const toManager = { show: 'all', default: 'visible', only: 'archived' }
      let viewStore = null
      let lastServerStamp = 0
      let lastLocal = null
      const resolve = () => {
        try {
          const entries = ctx.slots && typeof ctx.slots.entries === 'function' ? ctx.slots.entries('sidebar.workspaces') : []
          for (const entry of entries) {
            const store = entry && (entry.store || (entry.options && entry.options.store))
            if (store && typeof store.create === 'function') {
              const instance = store.create()
              if (instance && instance.actions && typeof instance.actions.setArchivedFilter === 'function') return instance
            }
          }
        } catch (e) {}
        return null
      }
      const applyFilter = (f) => {
        viewStore = viewStore || resolve()
        const next = toDsh[f]
        if (!viewStore || !next) return
        const cur = viewStore.getSnapshot().archivedFilter
        if (cur !== next) viewStore.actions.setArchivedFilter(next)
        lastLocal = next
      }
      const poll = async () => {
        try {
          const r = await fetch('http://127.0.0.1:18765/api/view-filter')
          const d = await r.json()
          if (!d || d.updatedAt === lastServerStamp) return
          const first = lastServerStamp === 0
          lastServerStamp = d.updatedAt
          if (!first && d.source === 'sidebar') return
          applyFilter(d.filter)
        } catch (e) {}
      }
      const watch = setInterval(() => {
        viewStore = viewStore || resolve()
        if (!viewStore) return
        const cur = viewStore.getSnapshot().archivedFilter
        if (lastLocal === null) { lastLocal = cur; return }
        if (cur !== lastLocal) {
          lastLocal = cur
          const f = toManager[cur]
          if (f) fetch('http://127.0.0.1:18765/api/view-filter', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ filter: f, source: 'sidebar' })
          }).catch(() => {})
        }
      }, 400)
      const timer = setInterval(poll, 800)
      try { window.__dshSessionBatchRefreshView = poll } catch (e) {}
      poll()
      return () => { clearInterval(timer); clearInterval(watch); try { if (window.__dshSessionBatchRefreshView === poll) delete window.__dshSessionBatchRefreshView } catch (e) {} }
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
        if (typeof ctx.effect === 'function') ctx.effect(() => installDefaultWorkspace(ctx), 'dsh-session-batch-entry: default workspace')
        else installDefaultWorkspace(ctx)
        if (typeof ctx.effect === 'function') ctx.effect(() => installViewFilterSync(ctx), 'dsh-session-batch-entry: view filter sync')
        else installViewFilterSync(ctx)
      },
    }
  },
})
