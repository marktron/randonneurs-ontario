/* The try-it page for the finish validator. Plain script; the validator itself
   is validator.js, bundled from lib/finish-validator by build.mjs. */
;(() => {
  const V = window.FinishValidator
  const $ = (id) => document.getElementById(id)
  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
    )

  const OPTION_KEYS = [
    'corridorM',
    'maxGapKm',
    'maxTotalGapKm',
    'earlyStartToleranceMin',
    'submittedTimeToleranceMin',
    'vehicleSpeedKmh',
    'enforceIntermediateClose',
  ]

  // ---- Example events (invented routes, clearly labelled) -------------------
  const examples = {
    'ex-loop': () => {
      const posted = V.makeLoopRoute(44.39, -79.69, 203, 3)
      return { posted, controls: V.controlsAlong(posted, 5), time: '07:00' }
    },
    'ex-oab': () => {
      const posted = V.makeOutAndBackRoute(45.3, -75.9, 304, 5)
      return { posted, controls: V.controlsAlong(posted, 7), time: '06:00' }
    },
  }
  const exampleCache = {}

  // ---- Real club events (events.json and routes/ beside this page) -----------
  // Filled by loadEvents(). A route file is fetched when its event is chosen.
  const realEvents = {}
  const routeCache = {}
  const isReal = (key) => typeof key === 'string' && key.startsWith('ev:')
  let selection = 0

  async function loadEvents() {
    let list
    try {
      const response = await fetch('events.json')
      if (!response.ok) return
      list = await response.json()
    } catch {
      return // opened from a file, or published without the data: the examples still work
    }
    if (!Array.isArray(list) || list.length === 0) return
    const fmt = new Intl.DateTimeFormat('en-CA', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
    let html = ''
    for (const e of list) {
      if (!e || !e.id || !e.routeKey || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) continue
      const key = `ev:${e.id}`
      realEvents[key] = e
      const day = fmt.format(new Date(`${e.date}T12:00:00Z`))
      const name = /\d{3,4}\s*(km)?\s*$/i.test(e.name) ? e.name : `${e.name} ${e.distanceKm}`
      const where = e.chapter ? `, ${e.chapter}` : ''
      const bare = e.controlCount === 0 ? ' (no controls marked on the route)' : ''
      html += `<option value="${esc(key)}">${esc(`${day}: ${name}${where}${bare}`)}</option>`
    }
    $('real-events').innerHTML = html
    $('real-events').hidden = html === ''
  }

  async function loadRoute(routeKey) {
    if (!routeCache[routeKey]) {
      const response = await fetch(`routes/${encodeURIComponent(routeKey)}.json`)
      if (!response.ok)
        throw new Error(`The route of this event could not be loaded (${response.status}).`)
      const file = await response.json()
      const posted = V.buildRouteLine(
        file.line.map((p) => ({ lat: p[0], lng: p[1] })),
        file.totalKm
      )
      routeCache[routeKey] = {
        posted,
        controls: file.controls.map((c) => ({
          name: c.name,
          km: c.km,
          lat: c.lat,
          lng: c.lng,
          radiusM: 500,
        })),
        // A route with no controls marked is checked on its start, finish and road, and never validated.
        controlsKnown: file.controls.length > 0,
      }
    }
    return routeCache[routeKey]
  }

  /** Switch to a real event: its date and start time (unless `keep`), its route, then an invented ride on it. */
  async function selectRealEvent(key, sampleId, keep) {
    const e = realEvents[key]
    const mine = ++selection
    state.eventKey = key
    if (!keep) {
      state.date = e.date
      state.time = e.startTime
    }
    track = null
    $('track-name').textContent = ''
    syncInputs()
    if (!routeCache[e.routeKey]) {
      renderIdle('Loading the route', `Fetching the route and controls of ${e.name}.`)
    }
    try {
      await loadRoute(e.routeKey)
    } catch (err) {
      if (mine === selection) {
        renderIdle('The route could not be loaded', String(err && err.message ? err.message : err))
      }
      return
    }
    if (mine !== selection) return // another event was chosen meanwhile
    loadSample(sampleId)
  }
  const SAMPLES = [
    {
      id: 'clean',
      label: 'Clean ride',
      ride: (T) => ({
        stops: [
          { km: T * 0.25, minutes: 12 },
          { km: T * 0.5, minutes: 28 },
          { km: T * 0.75, minutes: 15 },
        ],
      }),
    },
    {
      id: 'shortcut',
      label: 'Short cut',
      ride: (T) => ({ cuts: [{ fromKm: T * 0.3, toKm: T * 0.41 }] }),
    },
    {
      id: 'detour',
      label: 'Detour',
      ride: (T) => ({ cuts: [{ fromKm: T * 0.6, toKm: T * 0.63, viaOffsetM: 4000 }] }),
    },
    {
      id: 'paused',
      label: 'Recording paused',
      ride: (T) => ({ silentKm: [{ fromKm: T * 0.55, toKm: T * 0.63 }] }),
    },
    { id: 'slow', label: 'Over the limit', ride: () => ({ speedKmh: 14.4 }) },
    { id: 'early', label: 'Left early', ride: () => ({ leaveAfterMin: -20 }) },
    {
      id: 'lift',
      label: 'Got a lift',
      ride: (T) => ({ speedOverrides: [{ fromKm: T * 0.45, toKm: T * 0.6, speedKmh: 75 }] }),
    },
    { id: 'clock', label: 'Clock 4 h off', ride: () => ({ clockOffsetMin: -240 }) },
    { id: 'abandon', label: 'Abandoned', ride: (T) => ({ stopAtKm: T * 0.7 }) },
  ]

  // ---- State ------------------------------------------------------------------
  const state = {
    eventKey: 'ex-loop',
    date: '2026-06-13',
    time: '07:00',
    direction: 'as_posted',
    altStart: '',
    submitted: '',
    options: {},
    sampleId: 'clean',
    ownControls: [],
  }
  let ownPosted = null
  let track = null
  let trackLabel = ''

  function currentEvent() {
    if (isReal(state.eventKey)) {
      const e = realEvents[state.eventKey]
      return (e && routeCache[e.routeKey]) || null
    }
    if (state.eventKey === 'own') {
      if (!ownPosted) return null
      return {
        posted: ownPosted,
        controls: state.ownControls
          .filter((c) => Number.isFinite(c.km))
          .map((c) => {
            const at = c.lat != null ? c : V.pointAtKm(ownPosted, c.km)
            return { name: c.name || 'Control', km: c.km, lat: at.lat, lng: at.lng, radiusM: 500 }
          }),
      }
    }
    exampleCache[state.eventKey] ??= examples[state.eventKey]()
    return exampleCache[state.eventKey]
  }

  function parseHM(text) {
    const m = /^\s*(\d{1,3})\s*[:h]\s*(\d{1,2})\s*$/.exec(text || '')
    return m ? Number(m[1]) * 60 + Number(m[2]) : null
  }

  function buildSpec() {
    const ev = currentEvent()
    if (!ev) return null
    const T = V.routeLengthKm(ev.posted)
    const o = parseFloat(state.altStart)
    const alt = Number.isFinite(o) && o > 0.1 && o < T - 0.1 ? Math.round(o * 10) / 10 : null
    const route = V.routeForRide(ev.posted, { direction: state.direction, startOffsetKm: alt })
    let controls = ev.controls
    if (state.direction === 'reversed' || alt != null) {
      const at = alt != null ? V.pointAtKm(ev.posted, alt) : null
      controls = V.transformControlsForRide(
        ev.controls.map((c) => ({
          name: c.name,
          distanceKm: c.km,
          lat: c.lat,
          lng: c.lng,
          notes: null,
          legRwgpsId: null,
          legName: null,
        })),
        {
          direction: state.direction,
          totalKm: Math.round(T * 10) / 10,
          start: at ? { offsetKm: alt, lat: at.lat, lng: at.lng, name: "Rider's start" } : null,
        }
      ).map((c) => ({ name: c.name, km: c.distanceKm, lat: c.lat, lng: c.lng, radiusM: 500 }))
    }
    const [y, mo, d] = state.date.split('-').map(Number)
    const [hh, mm] = state.time.split(':').map(Number)
    if (![y, mo, d, hh, mm].every(Number.isFinite)) return null
    return {
      startAt: V.createTorontoDate(y, mo - 1, d, hh, mm).getTime(),
      nominalKm: V.getNominalDistanceForRouteLength(T),
      routeKm: Math.round(T * 10) / 10,
      route,
      controls,
      submittedElapsedMin: parseHM(state.submitted),
      ...(ev.controlsKnown === false ? { controlsKnown: false } : {}),
    }
  }

  // ---- Rendering --------------------------------------------------------------
  const clock = (ms) => (ms == null ? 'not seen' : V.formatControlTime(new Date(ms)))
  const km1 = (km) => (Math.round(km * 10) / 10).toFixed(1)

  function renderIdle(title, text) {
    $('verdict').className = 'verdict idle'
    $('verdict').innerHTML = `<div class="v"><b>${esc(title)}</b></div><p>${esc(text)}</p>`
    $('tiles').innerHTML = ''
    for (const id of ['map-box', 'controls-box', 'exc-box']) $(id).hidden = true
  }

  function render(spec, result, ms) {
    const blockers = result.exceptions.filter((e) => e.severity === 'blocker')
    const title = {
      validated: 'Validated',
      review: 'Needs an organizer',
      unreadable: 'Cannot be read',
    }[result.verdict]
    const sub =
      result.verdict === 'validated'
        ? 'Every check passed. No organizer review needed.'
        : result.verdict === 'review'
          ? `${blockers.length} ${blockers.length === 1 ? 'exception stops' : 'exceptions stop'} this ride from being confirmed automatically.`
          : (blockers[0]?.message ?? '')
    $('verdict').className = `verdict ${result.verdict}`
    $('verdict').innerHTML =
      `<div class="v"><b>${title}</b><small>checked in ${ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`}</small></div><p>${esc(sub)}</p>`

    const s = result.stats
    const okControls = result.passages.filter((p) => p.status === 'ok').length
    const tiles = [
      [
        'Time',
        result.elapsedMin != null ? V.formatDuration(result.elapsedMin) : 'none',
        `limit ${V.formatDuration(result.limitMin)}`,
      ],
      ['Route proven', `${km1(s.coveredKm)} km`, `of ${km1(s.routeKm)} km`],
      ['Controls', `${okControls} of ${result.passages.length}`, 'seen in their windows'],
      [
        'Recording',
        `${km1(s.trackKm)} km`,
        `${s.timedPoints.toLocaleString('en-CA')} points, longest silence ${Math.round(s.longestSilenceMin)} min`,
      ],
    ]
    $('tiles').innerHTML = tiles
      .map(
        ([k, x, sub2]) =>
          `<div class="tile"><div class="k">${k}</div><div class="x">${esc(x)}</div><div class="s">${esc(sub2)}</div></div>`
      )
      .join('')

    const label = { ok: 'In window', early: 'Too early', late: 'Too late', missed: 'Not seen' }
    $('controls').innerHTML = result.passages
      .map((p, i) => {
        const seen = p.passageAt == null ? 'not seen' : clock(p.passageAt)
        const how =
          p.passageAt == null
            ? ''
            : i === 0
              ? ' (left)'
              : p.basis === 'on_route'
                ? ' (by route distance)'
                : ''
        return `<tr><td>${esc(p.name)}</td><td class="n">${km1(p.km)}</td><td class="t">${clock(p.openAt)}</td><td class="t">${clock(p.closeAt)}</td><td class="t">${esc(seen)}${how}</td><td><span class="pill ${p.status}">${label[p.status]}</span></td></tr>`
      })
      .join('')
    $('controls-box').hidden = false

    $('exceptions').innerHTML = result.exceptions.length
      ? result.exceptions
          .map(
            (e) =>
              `<li><span class="tag ${e.severity}">${e.severity === 'blocker' ? 'Stops validation' : 'Note'}</span><span>${esc(e.message)}</span></li>`
          )
          .join('')
      : '<li style="display:block"><p class="none">None. The recording follows the whole route and every control was passed inside its window.</p></li>'
    $('exc-box').hidden = false

    drawMap(spec, result)
  }

  function drawMap(spec, result) {
    const W = 800
    const pad = 22
    const all = spec.route.concat(track.points)
    let minLat = Infinity,
      maxLat = -Infinity,
      minLng = Infinity,
      maxLng = -Infinity
    for (const p of all) {
      if (p.lat < minLat) minLat = p.lat
      if (p.lat > maxLat) maxLat = p.lat
      if (p.lng < minLng) minLng = p.lng
      if (p.lng > maxLng) maxLng = p.lng
    }
    const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180)
    const spanX = Math.max(1e-6, (maxLng - minLng) * kx)
    const spanY = Math.max(1e-6, maxLat - minLat)
    const H = Math.round(Math.min(420, Math.max(200, ((W - 2 * pad) * spanY) / spanX + 2 * pad)))
    const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY)
    const ox = (W - spanX * scale) / 2
    const oy = (H - spanY * scale) / 2
    const xy = (p) => [ox + (p.lng - minLng) * kx * scale, H - oy - (p.lat - minLat) * scale]
    const line = (pts, maxN) => {
      const step = Math.max(1, Math.ceil(pts.length / maxN))
      const out = []
      for (let i = 0; i < pts.length; i += step)
        out.push(
          xy(pts[i])
            .map((n) => n.toFixed(1))
            .join(',')
        )
      out.push(
        xy(pts[pts.length - 1])
          .map((n) => n.toFixed(1))
          .join(',')
      )
      return out.join(' ')
    }
    let svg = `<polyline points="${line(spec.route, 1500)}" fill="none" stroke="var(--routeline)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`
    svg += `<polyline points="${line(track.points, 4000)}" fill="none" stroke="var(--track)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
    for (const e of result.exceptions) {
      if (e.severity !== 'blocker' || e.km == null || e.controlIndex != null) continue
      const [x, y] = xy(V.pointAtKm(spec.route, e.km))
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="none" stroke="var(--bad)" stroke-width="3"/>`
    }
    result.passages.forEach((p, i) => {
      const [x, y] = xy(V.pointAtKm(spec.route, Math.min(p.km, result.stats.routeKm)))
      const colour = p.status === 'ok' ? 'var(--ink)' : 'var(--bad)'
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" fill="var(--paper)" stroke="${colour}" stroke-width="3"/><text x="${(x + 12).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="13" font-family="Noto Sans, sans-serif" fill="var(--ink)" stroke="var(--panel)" stroke-width="3" paint-order="stroke">${i + 1}</text>`
    })
    $('map').setAttribute('viewBox', `0 0 ${W} ${H}`)
    $('map').innerHTML = svg
    $('map-box').hidden = false
  }

  function run() {
    const spec = buildSpec()
    if (!spec)
      return renderIdle(
        'Waiting for a route',
        "Drop the route file for your event, then the rider's recording."
      )
    if (!track)
      return renderIdle(
        'Waiting for a recording',
        "Drop the rider's file, or try an invented ride."
      )
    const t0 = performance.now()
    let result
    try {
      result = V.validateRide(track, spec, state.options)
    } catch (err) {
      return renderIdle('Something went wrong', String(err && err.message ? err.message : err))
    }
    render(spec, result, performance.now() - t0)
  }

  // ---- Inputs -----------------------------------------------------------------
  function loadSample(id) {
    const spec = buildSpec()
    const sample = SAMPLES.find((s) => s.id === id)
    if (!spec || !sample) return
    const simulated = V.simulateRide(spec.route, {
      startAt: spec.startAt,
      seed: 11,
      ...sample.ride(spec.routeKm),
    })
    // Through GPX text and the real parser, the way a rider's file arrives.
    track = V.parseTrackFile(new TextEncoder().encode(V.toGpx(simulated)), `${id}.gpx`)
    trackLabel = `Invented ride: ${sample.label.toLowerCase()}`
    state.sampleId = id
    syncSamples()
    $('track-name').textContent = trackLabel
    $('track-err').hidden = true
    run()
  }

  function syncSamples() {
    const isExample = state.eventKey !== 'own'
    $('samples-box').style.display = isExample ? '' : 'none'
    $('samples').innerHTML = SAMPLES.map(
      (s) =>
        `<button type="button" class="chip" data-sample="${s.id}" aria-pressed="${state.sampleId === s.id}">${s.label}</button>`
    ).join('')
  }

  async function readFiles(files) {
    const out = []
    for (const f of files) out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
    return out
  }

  async function onTrackFiles(files) {
    if (!files.length) return
    try {
      const read = await readFiles(files)
      const parsed = read.map((f) => V.parseTrackFile(f.bytes, f.name))
      track = parsed.length > 1 ? V.mergeTracks(parsed) : parsed[0]
      trackLabel = read.map((f) => f.name).join(', ')
      state.sampleId = null
      syncSamples()
      $('track-name').textContent =
        `${trackLabel}: ${track.points.length.toLocaleString('en-CA')} points${track.warnings.length ? `. ${track.warnings.join(' ')}` : ''}`
      $('track-err').hidden = true
      run()
    } catch (err) {
      $('track-err').textContent = String(err && err.message ? err.message : err)
      $('track-err').hidden = false
    }
  }

  const CONTROL_NAME =
    /^\s*(ctl|ctrl|control|contr[oô]le|checkpoint|start|finish|d[ée]part|arriv[ée]e)\b/i
  function controlsFromGpx(text, posted) {
    const index = new V.RouteIndex(posted, 300)
    const found = []
    const re = /<(?:\w+:)?wpt\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?wpt>/g
    let m
    while ((m = re.exec(text))) {
      const lat = parseFloat((/lat\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1])
      const lng = parseFloat((/lon\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1])
      const name = (
        (/<(?:\w+:)?name>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/(?:\w+:)?name>/.exec(m[2]) ||
          [])[1] || ''
      ).trim()
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !CONTROL_NAME.test(name)) continue
      for (const c of index.candidates(lat, lng, 300)) {
        found.push({
          km: Math.round(c.km * 10) / 10,
          name: name.replace(/^\s*(ctl|ctrl|control)\s*[-:]?\s*/i, ''),
          lat,
          lng,
        })
      }
    }
    found.sort((a, b) => a.km - b.km)
    return found.filter((c, i) => i === 0 || c.km - found[i - 1].km > 0.2)
  }

  async function onRouteFile(files) {
    if (!files.length) return
    try {
      const [f] = await readFiles(files)
      const parsed = V.parseTrackFile(f.bytes, f.name)
      if (parsed.points.length < 2) throw new Error('That file has no line in it.')
      ownPosted = V.buildRouteLine(parsed.points)
      const T = V.routeLengthKm(ownPosted)
      const text = parsed.format === 'gpx' ? new TextDecoder().decode(f.bytes) : ''
      let controls = text ? controlsFromGpx(text, ownPosted) : []
      if (!controls.some((c) => c.km < 1))
        controls.unshift({ km: 0, name: 'Start', lat: null, lng: null })
      if (!controls.some((c) => c.km > T - 1.5))
        controls.push({ km: Math.round(T * 10) / 10, name: 'Finish', lat: null, lng: null })
      state.ownControls = controls
      $('route-name').textContent =
        `${f.name}: ${km1(T)} km, ${controls.length} controls found. Check the list and add any that are missing.`
      $('route-err').hidden = true
      renderControlRows()
      run()
    } catch (err) {
      $('route-err').textContent = String(err && err.message ? err.message : err)
      $('route-err').hidden = false
    }
  }

  function renderControlRows() {
    $('ctl-rows').innerHTML = state.ownControls
      .map(
        (c, i) =>
          `<tr><td style="width:84px"><input type="number" id="ctl-km-${i}" data-i="${i}" data-f="km" step="0.1" min="0" value="${Number.isFinite(c.km) ? c.km : ''}" aria-label="Control ${i + 1} distance in km"></td><td><input type="text" id="ctl-name-${i}" data-i="${i}" data-f="name" value="${esc(c.name)}" aria-label="Control ${i + 1} name"></td><td style="width:30px"><button type="button" data-del="${i}" aria-label="Remove control ${i + 1}">&times;</button></td></tr>`
      )
      .join('')
  }

  function syncInputs() {
    $('event').value = state.eventKey
    $('date').value = state.date
    $('time').value = state.time
    $('direction').value = state.direction
    $('altstart').value = state.altStart
    $('submitted').value = state.submitted
    const own = state.eventKey === 'own'
    $('own-route').hidden = !own
    $('own-route').style.display = own ? 'flex' : 'none'
    for (const k of OPTION_KEYS) {
      const el = $(`o-${k}`)
      const v = state.options[k] ?? V.DEFAULT_OPTIONS[k]
      if (el.type === 'checkbox') el.checked = !!v
      else el.value = v
    }
    syncSamples()
    renderControlRows()
  }

  function wire() {
    $('event').addEventListener('change', (e) => {
      if (isReal(e.target.value)) return selectRealEvent(e.target.value, 'clean', false)
      selection++
      state.eventKey = e.target.value
      track = null
      $('track-name').textContent = ''
      if (state.eventKey !== 'own') {
        state.time = currentEvent().time
        syncInputs()
        loadSample('clean')
      } else {
        state.sampleId = null
        syncInputs()
        run()
      }
    })
    for (const [id, key] of [
      ['date', 'date'],
      ['time', 'time'],
      ['direction', 'direction'],
      ['altstart', 'altStart'],
      ['submitted', 'submitted'],
    ]) {
      $(id).addEventListener('change', (e) => {
        state[key] = e.target.value
        // An invented ride belongs to the event as it was set up: ride it again.
        if (state.sampleId && state.eventKey !== 'own' && key !== 'submitted')
          loadSample(state.sampleId)
        else run()
      })
    }
    for (const k of OPTION_KEYS) {
      $(`o-${k}`).addEventListener('change', (e) => {
        const el = e.target
        const v = el.type === 'checkbox' ? el.checked : parseFloat(el.value)
        if (el.type === 'checkbox' || Number.isFinite(v)) state.options[k] = v
        run()
      })
    }
    $('samples').addEventListener('click', (e) => {
      const id = e.target.closest('[data-sample]')?.dataset.sample
      if (id) loadSample(id)
    })
    $('track-file').addEventListener('change', (e) => onTrackFiles([...e.target.files]))
    $('route-file').addEventListener('change', (e) => onRouteFile([...e.target.files]))
    for (const [zone, handler] of [
      ['track-drop', onTrackFiles],
      ['route-drop', onRouteFile],
    ]) {
      const el = $(zone)
      el.addEventListener('dragover', (e) => {
        e.preventDefault()
        el.classList.add('over')
      })
      el.addEventListener('dragleave', () => el.classList.remove('over'))
      el.addEventListener('drop', (e) => {
        e.preventDefault()
        el.classList.remove('over')
        handler([...e.dataTransfer.files])
      })
    }
    $('ctl-rows').addEventListener('change', (e) => {
      const i = Number(e.target.dataset.i)
      const f = e.target.dataset.f
      if (!f || !state.ownControls[i]) return
      if (f === 'km') {
        state.ownControls[i].km = parseFloat(e.target.value)
        state.ownControls[i].lat = null
        state.ownControls[i].lng = null
      } else state.ownControls[i].name = e.target.value
      run()
    })
    $('ctl-rows').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]')
      if (!del) return
      state.ownControls.splice(Number(del.dataset.del), 1)
      renderControlRows()
      run()
    })
    $('ctl-add').addEventListener('click', () => {
      state.ownControls.push({ km: NaN, name: '', lat: null, lng: null })
      renderControlRows()
    })
  }

  function start(saved) {
    if (saved && typeof saved === 'object') {
      for (const k of [
        'eventKey',
        'date',
        'time',
        'direction',
        'altStart',
        'submitted',
        'sampleId',
      ]) {
        if (typeof saved[k] === 'string' || saved[k] === null) state[k] = saved[k]
      }
      if (saved.options && typeof saved.options === 'object') state.options = saved.options
      if (state.eventKey === 'own') state.eventKey = 'ex-loop' // the route file itself is not kept
      if (!examples[state.eventKey] && !isReal(state.eventKey)) state.eventKey = 'ex-loop'
    }
    // A real event can only be restored once the list of events has loaded.
    const wanted = isReal(state.eventKey) ? state.eventKey : null
    if (wanted) state.eventKey = 'ex-loop'
    const sampleId =
      state.sampleId && SAMPLES.some((s) => s.id === state.sampleId) ? state.sampleId : 'clean'
    $('version').textContent =
      `Validator version ${V.VALIDATOR_VERSION}. The examples are invented routes and rides.`
    wire()
    syncInputs()
    if (wanted) renderIdle('Loading the event', 'Fetching the 2026 club events.')
    else loadSample(sampleId)
    loadEvents().then(() => {
      if (Object.keys(realEvents).length > 0) {
        $('version').textContent =
          `Validator version ${V.VALIDATOR_VERSION}. The 2026 events use the club's real routes and controls from RideWithGPS. The rides offered here are invented, and so are the two example routes.`
      }
      if (!wanted) return
      if (realEvents[wanted]) selectRealEvent(wanted, sampleId, true)
      else loadSample(sampleId)
    })
  }

  const hot = window.claude && window.claude.hot
  if (hot && hot.snapshot) hot.snapshot(() => ({ ...state, ownControls: [] }))
  if (hot && hot.ready) hot.ready(start)
  else start((hot && hot.data) || {})
})()
