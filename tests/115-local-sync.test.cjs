const assert = require('node:assert/strict')
const { createHash, webcrypto } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const scriptPath = process.env.SCRIPT_UNDER_TEST || path.resolve(__dirname, '../视频字幕一体助手.user.js')
const source = fs.readFileSync(scriptPath, 'utf8')

function getDeclaration(name) {
    const startPattern = new RegExp('^    (?:async )?function ' + name + '\\(', 'm')
    const start = source.search(startPattern)
    assert.notEqual(start, -1, 'Missing function ' + name)
    const tail = source.slice(start + 1)
    const nextPattern = /^    (?:async )?function [A-Za-z_$][\w$]*\(/gm
    const next = nextPattern.exec(tail)
    return source.slice(start, next ? start + 1 + next.index : source.length)
}

function getDeclarationOrUnimplemented(name) {
    if (source.search(new RegExp('^    (?:async )?function ' + name + '\\(', 'm')) >= 0) {
        return getDeclaration(name)
    }
    return `function ${name}() { throw new Error('not implemented: ${name}') }`
}

function getConstant(name) {
    const pattern = new RegExp('^    const ' + name + ' = .*$', 'm')
    const match = source.match(pattern)
    assert.ok(match, 'Missing constant ' + name)
    return match[0]
}

const declarations = [
    getConstant('LOCAL_SYNC_TASK_VERSION'),
    getConstant('LOCAL_SYNC_CONCURRENCY'),
    getConstant('LOCAL_SYNC_CODE_RE'),
    getConstant('LOCAL_SYNC_NUMBER_PAIR_RE'),
    getConstant('LOCAL_SYNC_NUMBER_RE'),
    getDeclaration('normalizeLocalSyncCode'),
    getDeclaration('extractLocalSyncCodeFromName'),
    getDeclaration('get115SearchKeywords'),
    getDeclaration('get115FileNameKey'),
    getDeclaration('is115FolderItem'),
    getDeclaration('normalize115File'),
    getDeclaration('is115ZeroByteVideo'),
    getDeclaration('parse115SizeBytes'),
    getDeclaration('shouldReplace115LocalSubtitle'),
    getDeclaration('find115LocalSyncRemoteByName'),
    getDeclaration('find115FileInFolder'),
    getDeclaration('find115LocalSyncRemoteByRecord'),
    getDeclaration('find115LocalSyncScopedRemoteByRecord'),
    getDeclaration('find115LocalSyncMatches'),
    getDeclaration('applyLocalSyncRemoteToSameName'),
    getDeclaration('getLocalSyncFolderName'),
    getDeclaration('getLocalSyncUploadName'),
    getDeclaration('find115LocalSyncVideoFolder'),
    getDeclaration('find115FolderByName'),
    getDeclaration('find115TopLevelCloudDownloadFolder'),
    getDeclaration('ensure115LocalSyncFolder'),
    getDeclaration('resolve115LocalSyncFolder'),
    getDeclaration('waitFor115FileInFolder')
].join('\n')

const taskDeclarations = [
    getDeclaration('getLocalSyncRecordKey'),
    getDeclaration('serializeLocalSyncRecord'),
    getDeclaration('serializeLocalSyncTaskItem'),
    getDeclarationOrUnimplemented('createLocalSyncTask'),
    getDeclarationOrUnimplemented('restoreLocalSyncTask'),
    getDeclarationOrUnimplemented('createLocalSyncScan'),
    getDeclarationOrUnimplemented('restoreLocalSyncScan'),
    getDeclarationOrUnimplemented('ensureLocalSyncTask'),
    getDeclarationOrUnimplemented('snapshotLocalSyncTask'),
    getDeclaration('enqueueLocalSyncSnapshot')
].join('\n')

const syncStart = source.indexOf('        const syncItems = async items => {')
const syncEnd = source.indexOf('        state.scanAndRender = async () => {', syncStart)
assert.ok(syncStart >= 0 && syncEnd > syncStart, 'Missing local sync action')
const syncAction = source.slice(syncStart, syncEnd)

const context = vm.createContext({ URLSearchParams, setTimeout, clearTimeout, AbortController, DOMException, crypto: webcrypto })
vm.runInContext(`
    const folderChildren = new Map()
    const folderCreateCalls = []
    let remoteSearchItems = []
    async function query115LocalSyncRemoteFiles() {
        return remoteSearchItems
    }
    function setRemoteSearchItems(items) {
        remoteSearchItems = items
    }
    async function request115FolderChildren(cid) {
        return folderChildren.get(String(cid)) || []
    }
    async function request115JsonWithPageFallback(method, url, body) {
        const params = new URLSearchParams(body)
        const parentCid = params.get('pid')
        const name = params.get('cname')
        folderCreateCalls.push({ parentCid, name })
        const cid = 'created-' + folderCreateCalls.length
        folderChildren.set(parentCid, (folderChildren.get(parentCid) || []).concat({
            folderCid: cid, name, isFolder: true
        }))
        return { data: { cid } }
    }
    function get115FolderCidFromPayload(payload) {
        return String(payload && payload.data && payload.data.cid || '')
    }
    async function saveLocalSyncTask() {}
    async function saveLocalSyncScan() {}
    async function clearLocalSyncTask() {}
` + declarations + `
` + taskDeclarations + `
    async function runSyncItems(matches, targetCid, uploadBehavior) {
        const uploads = []
        const state = {
            directories: [{}], matches, folderPromises: new Map(), syncingItems: new Map(), syncing: false,
            renderCurrent() {}, setStatusCurrent(message, level) {
                state.message = message
                state.level = level
            }
        }
        const targetInput = { value: targetCid }
        const uploadMode = { disabled: false }
        const forceLeaseButton = { style: {} }
        const updateButtons = () => {}
        const isItemExcluded = item => Boolean(item.excluded)
        const saveLocalSyncTargetCid = () => true
        const notifyLocalSyncChanged = () => {}
        const uploadLocalSyncFile = async (item, cid, onProgress, replaceRemote) => {
            uploads.push({ name: item.record.name, cid, replaced: Boolean(replaceRemote) })
            if (uploadBehavior) await uploadBehavior(item)
            return { name: item.record.name, parentCid: cid, isVideo: item.record.kind === 'video' }
        }
` + syncAction + `
        await syncItems(matches)
        return { uploads, matches, message: state.message, level: state.level }
    }
    globalThis.api = {
        folderChildren,
        folderCreateCalls,
        normalizeLocalSyncCode,
        extractLocalSyncCodeFromName,
        get115SearchKeywords,
        find115LocalSyncRemoteByRecord,
        find115LocalSyncScopedRemoteByRecord,
        find115LocalSyncMatches,
        normalize115File,
        runSyncItems,
        setRemoteSearchItems,
        getLocalSyncFolderName,
        find115LocalSyncVideoFolder,
        ensure115LocalSyncFolder,
        resolve115LocalSyncFolder
        ,createLocalSyncTask
        ,restoreLocalSyncTask
        ,createLocalSyncScan
        ,restoreLocalSyncScan
        ,waitFor115FileInFolder
    }
`, context)

const api = context.api

test('successful 115 responses cannot be mistaken for logged-out responses by file metadata', () => {
    const ctx = vm.createContext({})
    vm.runInContext(getDeclaration('is115LoginFailure') + '\nglobalThis.check = is115LoginFailure;', ctx)
    const response = { status: 200 }
    for (const metadata of [
        { is_login: 1 },
        { data: [{ n: 'login-test.mp4', fid: '1990001123' }] },
        { data: [{ n: 'AUTH-101.mp4', thumb: 'https://example.invalid/?auth_key=mock' }] }
    ]) {
        assert.equal(ctx.check(response, { state: true, ...metadata }), false)
    }
})

test('115 login checks use explicit auth errors and keep permission denials separate', () => {
    const ctx = vm.createContext({})
    vm.runInContext(getDeclaration('is115LoginFailure') + '\nglobalThis.check = is115LoginFailure;', ctx)
    for (const payload of [
        { state: false, errno: 990001 },
        { state: false, error: '请先登录' },
        { state: false, error: 'not logged in' },
        { state: false, data: { code: '990001' } }
    ]) assert.equal(ctx.check({ status: 200 }, payload), true)
    assert.equal(ctx.check({ status: 401 }, {}), true)
    assert.equal(ctx.check({ status: 403 }, { state: false, message: '没有删除权限' }), false)
    assert.equal(ctx.check({ status: 200 }, { data: [{ n: 'authentication.mp4' }], is_login: 1 }), false)
})

test('actual page request accepts successful file-list JSON containing login and authorization fields', async () => {
    const payload = { state: true, count: 1, is_login: 1, data: [{ fid: 'demo', n: 'AUTH-101.mp4' }] }
    const ctx = vm.createContext({ AbortController, setTimeout, clearTimeout,
        get115PageFetch: () => async (url, options) => {
            assert.equal(options.credentials, 'include')
            return { status: 200, text: async () => JSON.stringify(payload) }
        }
    })
    vm.runInContext(getDeclaration('is115LoginFailure') + getDeclaration('request115JsonFromPage') + '\nglobalThis.request = request115JsonFromPage;', ctx)
    const result = await ctx.request('GET', 'https://webapi.115.com/files?cid=70')
    assert.equal(result.state, true)
    assert.equal(result.data[0].fid, 'demo')
})

function webUploadHarness({ defer = false, error = false } = {}) {
    const calls = { files: [], starts: 0, stops: 0, destroys: 0, removes: 0 }
    let callback
    let config
    const instance = {
        div: '#div_test', addFile(files) { calls.files.push(...files) },
        start() {
            calls.starts += 1
            config.changeProgress(0.5)
            queueMicrotask(() => error
                ? config.uploadError(null, { result: { message: 'upload rejected' } })
                : config.uploadSuccess(calls.files[0], { state: true, data: { file_id: 'uploaded' } }))
        },
        stop() { calls.stops += 1 }, destroy() { calls.destroys += 1 }
    }
    class OfficialUploader {
        getPlupload(fn, options) {
            callback = fn
            config = options
            calls.params = options.params()
            if (!defer) fn(instance)
        }
    }
    const page = { USER_ID: '1001', frames: [], oofUtil: { ossUpload: OfficialUploader },
        document: { querySelector() { return { remove() { calls.removes += 1 } } } } }
    const ctx = vm.createContext({ unsafeWindow: page, setTimeout, clearTimeout, DOMException,
        LOCAL_SYNC_UPLOAD_TIMEOUT: 1000, localSyncWebLibraries: new WeakMap() })
    vm.runInContext(getDeclaration('get115WebUploadContext') + getDeclaration('upload115WebFile') +
        '\nglobalThis.upload = upload115WebFile;', ctx)
    return { ctx, page, calls, completeInitialization: () => callback(instance) }
}

test('web uploader receives the selected File bytes, correct target and progress without a file picker', async () => {
    const h = webUploadHarness()
    const file = new File(['selected file content'], 'DSE-565.srt')
    const progress = []
    const payload = await h.ctx.upload(file, '70', value => progress.push(value))
    assert.equal(h.calls.files[0], file)
    assert.equal(await h.calls.files[0].text(), 'selected file content')
    assert.equal(h.calls.params.target, 'U_1_70')
    assert.equal(h.calls.params.filesize, String(file.size))
    assert.equal(h.calls.params.userid, '1001')
    assert.equal(payload.data.file_id, 'uploaded')
    assert.equal(progress[0].total, file.size)
    assert.equal(h.calls.starts, 1)
    assert.equal(h.calls.stops, 1)
    assert.equal(h.calls.destroys, 1)
    assert.equal(h.calls.removes, 1)
})

test('web uploader rejects errors and releases its own upload instance', async () => {
    const h = webUploadHarness({ error: true })
    await assert.rejects(h.ctx.upload(new File(['data'], 'DSE-565.srt'), '70'), /upload rejected/)
    assert.equal(h.calls.stops, 1)
    assert.equal(h.calls.destroys, 1)
})

test('stopping before async uploader initialization prevents a late upload and frees the uploader', async () => {
    const h = webUploadHarness({ defer: true })
    const controller = new AbortController()
    const result = h.ctx.upload(new File(['data'], 'DSE-565.srt'), '70', null, controller.signal)
    await new Promise(resolve => setImmediate(resolve))
    controller.abort()
    await assert.rejects(result, { name: 'AbortError' })
    h.completeInitialization()
    assert.equal(h.calls.files.length, 0)
    assert.equal(h.calls.starts, 0)
    assert.equal(h.calls.destroys, 1)
})

test('web upload timeout rejects the task and prevents delayed component startup', async () => {
    const h = webUploadHarness({ defer: true })
    h.ctx.LOCAL_SYNC_UPLOAD_TIMEOUT = 5
    await assert.rejects(h.ctx.upload(new File(['data'], 'DSE-565.srt'), '70'), /上传超时/)
    h.completeInitialization()
    assert.equal(h.calls.starts, 0)
    assert.equal(h.calls.destroys, 1)
})

test('web library loads once for concurrent files and a stopped caller does not cancel another caller', async () => {
    const scripts = []
    const page = { oofUtil: {}, jQuery: {}, frames: [], document: {
        createElement() { return { remove() {} } }, documentElement: { appendChild(script) { scripts.push(script) } }
    } }
    const ctx = vm.createContext({ unsafeWindow: page, setTimeout, clearTimeout, DOMException, localSyncWebLibraries: new WeakMap() })
    vm.runInContext(getDeclaration('get115WebUploadContext') + '\nglobalThis.load = get115WebUploadContext;', ctx)
    const controller = new AbortController()
    const stopped = ctx.load(controller.signal)
    const running = ctx.load()
    assert.equal(scripts.length, 1)
    controller.abort()
    await assert.rejects(stopped, { name: 'AbortError' })
    class Factory { getPlupload() {} }
    page.oofUtil.ossUpload = Factory
    scripts[0].onload()
    assert.equal((await running).factory, Factory)
})

test('actual sync workers run at most two uploads and continue after one file fails', async () => {
    api.folderChildren.clear()
    api.folderChildren.set('70', [])
    api.setRemoteSearchItems([])
    const matches = Array.from({ length: 7 }, (_, index) => ({
        record: { code: 'TEST-' + index, name: 'TEST-' + index + '.mp4', kind: 'video', size: 100 },
        repairFolderCid: '70', status: 'pending', exists: false
    }))
    let active = 0
    let maximum = 0
    const result = await api.runSyncItems(matches, '70', async item => {
        maximum = Math.max(maximum, ++active)
        try {
            await new Promise(resolve => setTimeout(resolve, 5))
            if (item === matches[1]) throw new Error('one file failed')
        } finally { active -= 1 }
    })
    assert.equal(maximum, 2)
    assert.equal(result.uploads.length, 7)
    assert.equal(matches[1].status, 'failed')
    assert.equal(matches.filter(item => item.status === 'synced').length, 6)
})

test('115 child and bridge pages return before initializing either module', () => {
    const videoStart = source.indexOf('(function () {') + '(function () {'.length
    const videoEnd = source.indexOf('    const VIDEO_SCRIPT_VERSION', videoStart)
    const subtitleStart = source.indexOf('(function() {') + '(function() {'.length
    const subtitleEnd = source.indexOf('    // ==================== 全局配置常量', subtitleStart)
    const runGuard = (prefix, hostname, child = false) => {
        const window = {}; window.top = child ? {} : window
        return vm.runInNewContext('(function(){' + prefix + '\nreturn true})()', { location: { hostname }, window })
    }
    for (const hostname of ['q.115.com', 'webapi.115.com']) {
        assert.equal(runGuard(source.slice(videoStart, videoEnd), hostname), undefined)
        assert.equal(runGuard(source.slice(subtitleStart, subtitleEnd), hostname), undefined)
    }
    assert.equal(runGuard(source.slice(videoStart, videoEnd), '115.com', true), undefined)
    assert.equal(runGuard(source.slice(videoStart, videoEnd), '115.com'), true)
    assert.equal(runGuard(source.slice(subtitleStart, subtitleEnd), '115.com'), undefined)
    assert.equal(runGuard(source.slice(subtitleStart, subtitleEnd), 'missav.ai'), true)
})

test('saved directory and scan reads are deferred until panel opening and only start once', async () => {
    const start = source.indexOf('        state.loadSavedState = () => {')
    const end = source.indexOf('\n        renderDirectories()\n        updateButtons()\n        return card', start)
    assert.ok(start >= 0 && end > start)
    const calls = []
    const state = { directories: [], renderCurrent() {}, setStatusCurrent() {} }
    const ctx = vm.createContext({ state, renderDirectories() {}, updateButtons() {},
        loadLocalSyncDirectoryHandles: async () => { calls.push('handles'); return [{ name: 'local' }] },
        loadLocalSyncTask: async () => { calls.push('task'); return { items: [{}] } },
        loadLocalSyncScan: async () => { calls.push('scan'); return null },
        refreshSyncTask: async (resume, saved) => { assert.equal(resume, true); assert.equal(saved[0][0].name, 'local'); calls.push('restore') }
    })
    vm.runInContext(source.slice(start, end), ctx)
    assert.equal(calls.length, 0)
    await state.loadSavedState()
    await state.loadSavedState()
    assert.deepEqual(calls, ['handles', 'task', 'scan', 'restore'])
})

test('top-level initialization preserves child-frame rename detection with only one polling timer', async () => {
    let frameLoaded
    let intervals = 0
    const renamed = []
    const child = { frames: [], fetch: async () => ({ ok: true }) }
    const page = { frames: [child], fetch: async () => ({ ok: true }), addEventListener() {},
        document: { addEventListener(event, callback) { assert.equal(event, 'load'); frameLoaded = callback } } }
    const ctx = vm.createContext({ unsafeWindow: page, is115UserPage: () => true,
        URLSearchParams, LOCAL_SYNC_VIDEO_EXTENSIONS: /\.mp4$/i, LOCAL_SYNC_PARENT_RENAME_POLL_INTERVAL: 3000,
        localSyncParentRenamePollTimer: null, poll115CurrentFolderVideoRenames() {},
        schedule115ParentFolderRename: item => renamed.push(item),
        setInterval() { intervals += 1; return 1 }, console
    })
    vm.runInContext(['is115BatchRenameUrl', 'parse115BatchRenameBody', 'install115ParentRenameSync'].map(getDeclaration).join('\n') +
        '\ninstall115ParentRenameSync();', ctx)
    await child.fetch('https://webapi.115.com/files/batch_rename', { body: 'files_new_name[123]=222.mp4' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(renamed[0].fileId, '123')
    assert.equal(renamed[0].name, '222.mp4')
    const lateChild = { frames: [], fetch: async () => ({ ok: true }) }
    frameLoaded({ target: { tagName: 'IFRAME', contentWindow: lateChild } })
    await lateChild.fetch('https://webapi.115.com/files/batch_rename', { body: 'files_new_name[456]=333.mp4' })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(renamed[1].name, '333.mp4')
    assert.equal(intervals, 1)
})

test('current cloud folder can be resolved from the accessible file-list frame', () => {
    const denied = { get location() { throw new Error('cross origin') } }
    const ctx = vm.createContext({ location: { href: 'https://115.com/?cid=0' },
        unsafeWindow: { frames: [denied, { location: { href: 'https://115.com/?ct=file&cid=567' } }] } })
    vm.runInContext(getDeclaration('get115CurrentFolderCid') + '\nglobalThis.cid = get115CurrentFolderCid();', ctx)
    assert.equal(ctx.cid, '567')
})

const localVideos = [
    { kind: 'video', name: '030413-279 義母の筆下ろし教育 1.wmv' },
    { kind: 'video', name: '030413-279 義母の筆下ろし教育 2.wmv' },
    { kind: 'subtitle', name: '030413-279 義母の筆下ろし教育 1.srt' },
    { kind: 'subtitle', name: '030413-279 義母の筆下ろし教育 2.srt' }
]

test('persists a resumable sync task without serializing the transient File object', () => {
    const fileHandle = { kind: 'file', name: '030413-279.srt' }
    const item = {
        record: {
            file: { transient: true },
            fileHandle,
            name: '030413-279.srt',
            relativePath: 'sub/030413-279.srt',
            sourceName: '字幕目录',
            sourceIndex: 0,
            code: '030413-279',
            kind: 'subtitle',
            size: 123,
            lastModified: 456
        },
        status: 'syncing',
        selected: true,
        replaceExisting: false,
        exists: false,
        error: ''
    }
    const task = api.createLocalSyncTask([item], '')
    assert.equal(task.version, 1)
    assert.equal(task.status, 'running')
    assert.equal(task.targetCid, '')
    assert.equal(task.items.length, 1)
    assert.equal(task.items[0].record.file, undefined)
    assert.equal(task.items[0].record.fileHandle, fileHandle)

    const restored = api.restoreLocalSyncTask(task)
    assert.equal(restored.length, 1)
    assert.equal(restored[0].record.fileHandle, fileHandle)
    assert.equal(restored[0].status, 'pending')
    assert.equal(restored[0].selected, true)
})

test('stops polling when 115 never confirms the uploaded file', async () => {
    let checks = 0
    await assert.rejects(
        api.waitFor115FileInFolder('70', 'missing.srt', () => { checks += 1 }, { intervalMs: 0, maxAttempts: 3 }),
        /115入库核对超时.*已检查 3 次/
    )
    assert.equal(checks, 3)
})

test('restores the scanned card list without serializing transient File objects', () => {
    const fileHandle = { kind: 'file', name: '030413-279.srt' }
    const record = {
        file: { transient: true },
        fileHandle,
        name: '030413-279.srt',
        relativePath: 'sub/030413-279.srt',
        sourceName: '字幕目录',
        sourceIndex: 0,
        code: '030413-279',
        kind: 'subtitle',
        size: 123,
        lastModified: 456
    }
    const scan = api.createLocalSyncScan([record], [{
        record,
        status: 'pending',
        selected: true,
        replaceExisting: false,
        exists: false
    }])
    assert.equal(scan.version, 1)
    assert.equal(scan.records.length, 1)
    assert.equal(scan.matches.length, 1)
    assert.equal(scan.records[0].file, undefined)
    assert.equal(scan.matches[0].record.file, undefined)
    const restored = api.restoreLocalSyncScan(scan)
    assert.equal(restored.records[0].fileHandle, fileHandle)
    assert.equal(restored.matches[0].record.fileHandle, fileHandle)
    assert.equal(restored.matches[0].status, 'pending')
})

test('keeps numeric hyphenated numbers intact for parsing and search', () => {
    assert.equal(api.extractLocalSyncCodeFromName(localVideos[0].name), '030413-279')
    assert.deepEqual(JSON.parse(JSON.stringify(api.get115SearchKeywords('030413-279'))), {
        exact: '030413-279', fallback: '030413 279', display: '030413-279'
    })
})

test('does not let a remote video or another episode satisfy a subtitle/video row', () => {
    const remoteVideos = [
        { name: localVideos[0].name, isVideo: true, isFolder: false, parentCid: '70', sizeBytes: 900 },
        { name: localVideos[1].name, isVideo: true, isFolder: false, parentCid: '70', sizeBytes: 800 }
    ]
    assert.equal(api.find115LocalSyncRemoteByRecord(remoteVideos, localVideos[2]), null)
    assert.equal(api.find115LocalSyncRemoteByRecord(remoteVideos.slice(0, 1), localVideos[1]), null)
    assert.equal(api.find115LocalSyncRemoteByRecord(remoteVideos, localVideos[0]).name, localVideos[0].name)
})

test('does not treat a same-name subtitle in another remote folder as existing', () => {
    const remoteItems = [
        { name: localVideos[0].name, isVideo: true, isFolder: false, parentCid: '70' },
        { name: localVideos[2].name, isVideo: false, isFolder: false, parentCid: '99' }
    ]
    assert.equal(
        api.find115LocalSyncScopedRemoteByRecord(remoteItems, localVideos[2], localVideos, '030413-279'),
        null
    )
})

test('finds the same-name subtitle in the video folder even if an unrelated copy appears first', () => {
    const remoteItems = [
        { name: localVideos[0].name, isVideo: true, parentCid: '70' },
        { name: localVideos[2].name, parentCid: '99' },
        { name: localVideos[2].name.toUpperCase(), parentCid: '70' }
    ]
    assert.equal(api.find115LocalSyncScopedRemoteByRecord(remoteItems, localVideos[2], localVideos, '030413-279')?.parentCid, '70')
})

test('a rescan skips an unchanged priority subtitle but offers replacement for changed content of the same size', async () => {
    const contents = 'subtitle A'
    const remote = api.normalize115File({
        fid: '115', cid: '70', n: 'sync-101.srt', s: String(contents.length),
        sha: createHash('sha1').update(contents).digest('hex').toUpperCase()
    })
    api.setRemoteSearchItems([remote])
    const record = {
        name: 'SYNC-101.srt', code: 'SYNC-101', kind: 'subtitle', size: contents.length, preferSubtitle: true
    }
    const unchanged = { ...record, file: new Blob([contents]) }
    const lowerPriority = { ...unchanged, sourceIndex: 1, preferSubtitle: false }
    const results = await api.find115LocalSyncMatches([unchanged, lowerPriority])
    assert.deepEqual(Array.from(results, item => item.status), ['exists', 'exists'])
    const [changed] = await api.find115LocalSyncMatches([{ ...record, file: new Blob(['subtitle B']) }])
    assert.equal(changed.status, 'replace')
})

test('replaces a changed priority subtitle once and trusts the confirmed folder over stale search results', async () => {
    const oldContents = 'subtitle A'
    const newContents = 'subtitle B'
    const subtitle = contents => api.normalize115File({
        fid: contents === oldContents ? '31' : '32', cid: '70', n: 'sync-101.srt', s: contents.length,
        sha: createHash('sha1').update(contents).digest('hex')
    })
    const video = { name: 'sync-101.mp4', parentCid: '70', isVideo: true }
    const oldSubtitle = subtitle(oldContents)
    api.setRemoteSearchItems([video, oldSubtitle])
    api.folderChildren.set('70', [video, oldSubtitle])
    const record = {
        name: 'SYNC-101.srt', code: 'SYNC-101', kind: 'subtitle', size: newContents.length,
        preferSubtitle: true, file: new Blob([newContents])
    }
    const result = await api.runSyncItems(await api.find115LocalSyncMatches([record]), '')
    assert.equal(result.level, 'ok', result.message)
    assert.equal(result.uploads.length, 1)
    assert.equal(result.uploads[0].replaced, true)
    // Model the verified directory after the mock upload, while search still has the old index.
    api.folderChildren.set('70', [video, subtitle(newContents)])
    const [rescanned] = await api.find115LocalSyncMatches([record])
    assert.equal(rescanned.status, 'exists')
    assert.equal(rescanned.remote.fileId, '32')
    api.folderChildren.set('70', [])
})

test('skips a same-name MP4 in the destination even if its stale task requests replacement', async () => {
    const name = 'SYNC-101.mp4'
    const record = { name, code: 'SYNC-101', kind: 'video', size: 900, preferSubtitle: true }
    const remoteVideo = { name: name.toLowerCase(), parentCid: '70', sizeBytes: 800, isVideo: true }
    api.setRemoteSearchItems([
        { name: 'SYNC-101 alternate.mp4', parentCid: '70', isVideo: true },
        { name: 'SYNC-101.srt', parentCid: '70' }
    ])
    api.folderChildren.set('70', [remoteVideo])
    const [match] = await api.find115LocalSyncMatches([record])
    assert.equal(match.status, 'exists')
    assert.equal(match.remote.sizeBytes, 800)
    const result = await api.runSyncItems([{ record, status: 'replace', replaceExisting: true }], '')
    assert.equal(result.level, 'ok', result.message)
    assert.equal(result.uploads.length, 0)
    assert.equal(result.matches[0].status, 'exists')
    api.folderChildren.set('70', [])
})

test('without a checksum rounded sizes never trigger replacement, but different exact byte sizes do', async () => {
    const record = { name: 'SYNC-101.srt', code: 'SYNC-101', kind: 'subtitle', size: 22764, preferSubtitle: true }
    for (const [remoteSize, status] of [['22.23KB', 'exists'], ['22764', 'exists'], ['22899', 'replace']]) {
        api.setRemoteSearchItems([api.normalize115File({ fid: '11', cid: '70', n: 'sync-101.srt', s: remoteSize })])
        const [match] = await api.find115LocalSyncMatches([record])
        assert.equal(match.status, status)
    }
})

test('checks the existing numbered destination when global search misses a subtitle', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [{ folderCid: '71', name: 'SYNC-102', isFolder: true }])
    api.folderChildren.set('71', [{ name: 'sync-102.srt', parentCid: '71', sizeBytes: 32799 }])
    api.setRemoteSearchItems([{ name: 'SYNC-102.wmv', parentCid: '10', isVideo: true }])
    const before = api.folderCreateCalls.length
    const record = { name: 'SYNC-102.srt', code: 'SYNC-102', kind: 'subtitle', size: 32799, preferSubtitle: true }
    const [match] = await api.find115LocalSyncMatches([record])
    assert.equal(match.status, 'exists')
    assert.equal(match.remote.parentCid, '71')
    assert.equal(api.folderCreateCalls.length, before)
})

test('rechecks destination contents before uploading a stale pending task or replacing an unchanged subtitle', async () => {
    const record = { name: 'SYNC-101.srt', code: 'SYNC-101', kind: 'subtitle', size: 22764, preferSubtitle: true }
    const remote = { name: 'sync-101.srt', parentCid: '70', sizeBytes: 22764 }
    api.folderChildren.set('70', [remote])
    api.setRemoteSearchItems([{ name: 'sync-101.wmv', parentCid: '70', isVideo: true }])
    for (const status of ['pending', 'replace']) {
        const result = await api.runSyncItems([{ record, status, replaceExisting: status === 'replace' }], '')
        assert.equal(result.level, 'ok', result.message)
        assert.equal(result.uploads.length, 0)
        assert.equal(result.matches[0].status, 'exists')
    }
    api.folderChildren.set('70', [])
})

test('uploads the priority copy only when a batch includes two local copies of the same missing subtitle', async () => {
    const record = { name: 'SYNC-101.srt', code: 'SYNC-101', kind: 'subtitle', size: 22764 }
    api.folderChildren.set('70', [])
    api.setRemoteSearchItems([{ name: 'sync-101.wmv', parentCid: '70', isVideo: true }])
    const matches = [
        { record: { ...record, sourceIndex: 1, sourceName: 'Lower' }, status: 'pending' },
        { record: { ...record, sourceIndex: 0, sourceName: 'Higher' }, status: 'pending' }
    ]
    const result = await api.runSyncItems(matches, '')
    assert.equal(result.level, 'ok', result.message)
    assert.equal(result.uploads.length, 1)
    assert.deepEqual(Array.from(result.matches, item => item.status), ['exists', 'synced'])
})

test('marks both remote WMVs as existing while keeping both missing SRT rows pending', async () => {
    api.setRemoteSearchItems([
        { name: localVideos[0].name, isVideo: true, isFolder: false, parentCid: '70', sizeBytes: 900 },
        { name: localVideos[1].name, isVideo: true, isFolder: false, parentCid: '70', sizeBytes: 800 }
    ])
    const records = localVideos.map(record => ({ ...record, code: '030413-279' }))
    const results = await api.find115LocalSyncMatches(records)
    const byName = new Map(results.map(item => [item.record.name, [item.record.kind, item.status]]))
    assert.deepEqual(byName.get(localVideos[0].name), ['video', 'exists'])
    assert.deepEqual(byName.get(localVideos[1].name), ['video', 'exists'])
    assert.deepEqual(byName.get(localVideos[2].name), ['subtitle', 'pending'])
    assert.deepEqual(byName.get(localVideos[3].name), ['subtitle', 'pending'])
})

test('uses the shared video title without its trailing episode number as folder name', () => {
    assert.equal(api.getLocalSyncFolderName(localVideos, '030413-279'), '030413-279 義母の筆下ろし教育')
})

test('reuses the existing non-root directory containing the matching remote video', async () => {
    const remoteVideos = [
        { name: localVideos[0].name, isVideo: true, isFolder: false, parentCid: '70' },
        { name: localVideos[1].name, isVideo: true, isFolder: false, parentCid: '70' }
    ]
    assert.equal(await api.resolve115LocalSyncFolder('030413-279', localVideos, remoteVideos, '0'), '70')
    assert.equal(api.folderCreateCalls.length, 0)
})

test('creates a numbered folder only below the top-level cloud-download folder', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [])
    const cid = await api.resolve115LocalSyncFolder('030413-279', localVideos, [], '10')
    assert.equal(cid, 'created-1')
    assert.deepEqual(JSON.parse(JSON.stringify(api.folderCreateCalls[0])), {
        parentCid: '10', name: '030413-279 義母の筆下ろし教育'
    })
})

test('reuses a same-number folder already under cloud downloads', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [{ folderCid: '11', name: '030413-279 旧标题', isFolder: true }])
    const before = api.folderCreateCalls.length
    assert.equal(await api.resolve115LocalSyncFolder('030413-279', localVideos, [], '10'), '11')
    assert.equal(api.folderCreateCalls.length, before)
})

test('uses another existing non-root target directly and rejects root creation', async () => {
    api.folderChildren.set('0', [])
    api.folderChildren.set('20', [])
    const before = api.folderCreateCalls.length
    assert.equal(await api.resolve115LocalSyncFolder('030413-279', localVideos, [], '20'), '20')
    assert.equal(api.folderCreateCalls.length, before)
    await assert.rejects(api.resolve115LocalSyncFolder('030413-279', localVideos, [], '0'), /根目录/)
    await assert.rejects(api.ensure115LocalSyncFolder('0', '030413-279 title'), /禁止在115根目录创建/)
    await assert.rejects(api.ensure115LocalSyncFolder('20', '030413-279 title'), /只能在.*云下载/)
})

test('places missing subtitles in a numbered child when the remote videos are directly in cloud downloads', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [])
    api.setRemoteSearchItems(localVideos.slice(0, 2).map(record => ({
        name: record.name, isVideo: true, isFolder: false, parentCid: '10'
    })))
    const before = api.folderCreateCalls.length
    const matches = await api.find115LocalSyncMatches(localVideos.map(record => ({ ...record, code: '030413-279' })))
    const result = await api.runSyncItems(matches, '')
    assert.equal(result.level, 'ok', result.message)
    assert.equal(api.folderCreateCalls.length, before + 1)
    assert.equal(api.folderCreateCalls[before].parentCid, '10')
    assert.deepEqual(Array.from(result.uploads, item => item.name), localVideos.slice(2).map(record => record.name))
    assert.ok(result.uploads.every(item => item.cid === 'created-' + (before + 1)))
    assert.ok(result.matches.every(item => item.exists))
})

test('syncs a missing subtitle to the existing video parent without requiring a target CID', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.setRemoteSearchItems([{ name: localVideos[0].name, isVideo: true, isFolder: false, parentCid: '70' }])
    const before = api.folderCreateCalls.length
    const matches = await api.find115LocalSyncMatches([localVideos[2]].map(record => ({ ...record, code: '030413-279' })))
    const result = await api.runSyncItems(matches, '')
    assert.equal(result.level, 'ok', result.message)
    assert.equal(result.uploads.length, 1)
    assert.equal(result.uploads[0].cid, '70')
    assert.equal(api.folderCreateCalls.length, before)
})

test('automatically uses top-level cloud downloads when no target or remote parent is available', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [])
    const before = api.folderCreateCalls.length
    assert.equal(await api.resolve115LocalSyncFolder('030413-279', localVideos, [], ''), 'created-' + (before + 1))
    assert.equal(api.folderCreateCalls[before].parentCid, '10')
})

test('refuses an unknown default destination and never creates under a nested folder named cloud downloads', async () => {
    api.folderChildren.set('0', [])
    api.folderChildren.set('20', [{ folderCid: '21', name: '云下载', isFolder: true }])
    const before = api.folderCreateCalls.length
    await assert.rejects(api.resolve115LocalSyncFolder('030413-279', localVideos, [], ''), /云下载/)
    await assert.rejects(api.ensure115LocalSyncFolder('21', '030413-279 title'), /只能在.*云下载/)
    assert.equal(api.folderCreateCalls.length, before)
})

test('uses the remote video title for a new cloud-download child when only local subtitles are selected', async () => {
    api.folderChildren.set('0', [{ folderCid: '10', name: '云下载', isFolder: true }])
    api.folderChildren.set('10', [])
    const remoteVideos = localVideos.slice(0, 2).map(record => ({
        name: record.name, isVideo: true, isFolder: false, parentCid: '10'
    }))
    const before = api.folderCreateCalls.length
    const cid = await api.resolve115LocalSyncFolder('030413-279', localVideos.slice(2), remoteVideos, '20')
    assert.equal(cid, 'created-' + (before + 1))
    assert.equal(api.folderCreateCalls[before].parentCid, '10')
    assert.equal(api.folderCreateCalls[before].name, '030413-279 義母の筆下ろし教育')
})

test('blocks an explicitly selected root CID before creating a folder or uploading a file', async () => {
    const before = api.folderCreateCalls.length
    const matches = [{ record: { ...localVideos[2], code: '030413-279' }, exists: false, status: 'pending' }]
    const result = await api.runSyncItems(matches, '0')
    assert.equal(result.level, 'error')
    assert.match(result.message, /根目录/)
    assert.equal(result.uploads.length, 0)
    assert.equal(api.folderCreateCalls.length, before)
})

test('zero-byte videos remain selectable after scan and task restore, while unknown sizes stay distinct', async () => {
    api.folderChildren.clear()
    const record = { kind: 'video', code: 'DSE-565', name: 'DSE-565.mp4', size: 1024 }
    for (const size of [0, '0', '0KB']) {
        const remote = api.normalize115File({ n: record.name, fid: '90', cid: '70', s: size })
        api.setRemoteSearchItems([remote])
        api.folderChildren.set('70', [remote])
        const [match] = await api.find115LocalSyncMatches([record], null, '70')
        assert.equal(match.exists, false)
        assert.equal(match.status, 'replace')
        const saved = api.createLocalSyncTask([{ ...match, status: 'synced', exists: true }], '70')
        const [restored] = api.restoreLocalSyncTask(saved)
        assert.equal(restored.exists, false)
        assert.equal(restored.status, 'replace')
    }
    const unknown = api.normalize115File({ n: record.name, fid: '91', cid: '70' })
    api.setRemoteSearchItems([unknown])
    const [match] = await api.find115LocalSyncMatches([record], null, '70')
    assert.equal(match.exists, true)
    const healthy = api.normalize115File({ n: record.name, fid: '92', cid: '70', s: 1024 })
    const zero = api.normalize115File({ n: record.name, fid: '90', cid: '70', s: 0 })
    assert.equal(api.find115LocalSyncRemoteByRecord([zero, healthy], record).fileId, '92')
})

function videoUploadHarness({ sizes = [1024], failRename = false, originalSize = 0, abortAfterUpload = false } = {}) {
    const rows = new Map()
    const actions = []
    const controller = new AbortController()
    const file = new File([new Uint8Array(1024)], 'DSE-565.mp4', { lastModified: 12345 })
    const normalize = (id, name, size) => api.normalize115File({ fid: id, n: name, s: size, cid: '70' })
    if (originalSize !== null) rows.set('old', normalize('old', file.name, originalSize))
    const ctx = vm.createContext({
        File, URLSearchParams, DOMException, setTimeout, clearTimeout,
        LOCAL_SYNC_CONFIRM_INTERVAL: 0, LOCAL_SYNC_CONFIRM_MAX_ATTEMPTS: 3,
        get115FileNameKey: value => String(value || '').toLowerCase(),
        request115FolderChildren: async () => Array.from(rows.values()),
        init115LocalSyncUpload: async uploaded => {
            assert.equal(uploaded.size, file.size)
            assert.equal(uploaded.lastModified, file.lastModified)
            const index = actions.filter(a => a.type === 'upload').length
            const id = 'new-' + index
            actions.push({ type: 'upload', id, name: uploaded.name })
            rows.set(id, normalize(id, uploaded.name, sizes[Math.min(index, sizes.length - 1)]))
            if (abortAfterUpload) controller.abort()
            return { instant: true }
        },
        uploadLocalSyncToOss: async () => { throw new Error('unexpected OSS call') },
        rename115LocalSyncFile: async (remote, name) => {
            actions.push({ type: 'rename', id: remote.fileId })
            if (failRename) throw new Error('rename failed')
            rows.get(remote.fileId).name = name
        },
        delete115LocalSyncFile: async remote => {
            assert.equal(remote.sizeBytes, 0)
            assert.ok(Array.from(rows.values()).some(r => r.fileId !== remote.fileId && r.sizeBytesExact && r.sizeBytes === file.size))
            actions.push({ type: 'recycle', id: remote.fileId })
            rows.delete(remote.fileId)
        }
    })
    vm.runInContext([
        'is115ZeroByteVideo', 'find115LocalSyncRemoteByName', 'find115FileInFolder',
        'waitFor115FileInFolder', 'getLocalSyncUploadName', 'upload115LocalVideo', 'uploadLocalSyncFile',
        'get115NativeUploadEntry', 'upload115NativeVideo', 'recycle115ZeroByteVideo'
    ].map(getDeclaration).join('\n') + '\nglobalThis.upload = uploadLocalSyncFile; globalThis.wait = waitFor115FileInFolder;', ctx)
    const result = { record: { kind: 'video', code: 'DSE-565', name: file.name, file } }
    return { rows, actions, result, controller, ctx,
        run: () => ctx.upload(result, '70', null, null, null, { signal: controller.signal }) }
}

test('web video flow still verifies real cloud bytes, retries zero once and restores the final name', async () => {
    const h = videoUploadHarness({ sizes: [0, 1024], originalSize: null })
    h.ctx.get115WebUploadContext = async () => ({})
    h.ctx.upload115WebFile = h.ctx.init115LocalSyncUpload
    const remote = await h.ctx.upload(h.result, '70', null, null, null, { uploadMode: 'web' })
    assert.equal(h.actions.filter(action => action.type === 'upload').length, 2)
    assert.equal(remote.name, 'DSE-565.mp4')
    assert.equal(remote.sizeBytes, 1024)
    assert.equal(Array.from(h.rows.values()).some(row => row.sizeBytes === 0), false)
})

test('web success callbacks alone cannot mark persistently empty cloud videos as synced', async () => {
    const h = videoUploadHarness({ sizes: [0], originalSize: null })
    h.ctx.get115WebUploadContext = async () => ({})
    h.ctx.upload115WebFile = h.ctx.init115LocalSyncUpload
    await assert.rejects(h.ctx.upload(h.result, '70', null, null, null, { uploadMode: 'web' }), /0字节/)
    assert.equal(h.actions.filter(action => action.type === 'upload').length, 2)
    assert.equal(h.actions.some(action => action.type === 'rename'), false)
})

test('repairs an empty video only after a full-size temporary video is verified', async () => {
    const h = videoUploadHarness()
    const result = await h.run()
    assert.equal(result.sizeBytes, 1024)
    assert.equal(result.name, 'DSE-565.mp4')
    assert.deepEqual(h.actions.map(a => a.type), ['upload', 'recycle', 'rename'])
    assert.equal(h.rows.has('old'), false)
    assert.equal(h.result.uploadName, '')
})

test('automatically retries one zero-byte upload and recycles only confirmed empty copies after success', async () => {
    const h = videoUploadHarness({ sizes: [0, 1024] })
    const remote = await h.run()
    assert.equal(remote.sizeBytes, 1024)
    const uploads = h.actions.filter(a => a.type === 'upload')
    assert.equal(uploads.length, 2)
    assert.notEqual(uploads[0].name, uploads[1].name)
    assert.equal(h.rows.size, 1)
})

test('persistent zero-byte uploads stop after two attempts and preserve the original', async () => {
    const h = videoUploadHarness({ sizes: [0] })
    await assert.rejects(h.run(), error => error.code === 'ZERO_BYTE_VIDEO')
    assert.equal(h.actions.filter(a => a.type === 'upload').length, 2)
    assert.equal(h.actions.some(a => a.type === 'recycle' || a.type === 'rename'), false)
    assert.equal(h.rows.has('old'), true)
})

test('waits for correct video size and refuses unknown or truncated uploaded videos', async () => {
    for (const size of [undefined, 512]) {
        const h = videoUploadHarness({ sizes: [size] })
        await assert.rejects(h.run(), /大小.*本地/)
        assert.equal(h.actions.filter(a => a.type === 'upload').length, 1)
        assert.equal(h.rows.has('old'), true)
    }
    const h = videoUploadHarness()
    let checks = 0
    const query = h.ctx.request115FolderChildren
    h.ctx.request115FolderChildren = async () => {
        checks += 1
        return [{ name: 'probe.mp4', sizeBytes: checks === 1 ? 0 : 1024, sizeBytesExact: true }]
    }
    assert.equal((await h.ctx.wait('70', 'probe.mp4', null, { intervalMs: 0, maxAttempts: 3, expectedSize: 1024 })).sizeBytes, 1024)
    h.ctx.request115FolderChildren = query
})

test('rename failure preserves a verified temporary video and manual stop preserves the original', async () => {
    const rename = videoUploadHarness({ failRename: true })
    await assert.rejects(rename.run(), /rename failed/)
    assert.equal(rename.rows.has('old'), false)
    assert.equal(rename.rows.get('new-0').sizeBytes, 1024)
    assert.match(rename.rows.get('new-0').name, /\.syncing-/)
    const stopped = videoUploadHarness({ abortAfterUpload: true })
    await assert.rejects(stopped.run(), error => error.name === 'AbortError')
    assert.equal(stopped.actions.some(a => a.type === 'rename' || a.type === 'recycle'), false)
})

test('a healthy same-name video is protected even if it appears during a repair', async () => {
    const h = videoUploadHarness({ originalSize: 2048 })
    await assert.rejects(h.run(), /同名非空视频/)
    assert.equal(h.rows.get('old').sizeBytes, 2048)
    assert.equal(h.actions.some(a => a.type === 'recycle' || a.type === 'rename'), false)
})

test('a stale zero-byte task reaches the repair upload instead of being skipped by global search', async () => {
    api.folderChildren.clear()
    const record = { kind: 'video', code: 'DSE-565', name: 'DSE-565.mp4', size: 1024 }
    const empty = api.normalize115File({ fid: '90', n: record.name, cid: '70', s: 0 })
    api.setRemoteSearchItems([empty])
    api.folderChildren.set('70', [empty])
    const matches = await api.find115LocalSyncMatches([record], null, '70')
    const result = await api.runSyncItems(matches, '')
    assert.equal(result.uploads.length, 1)
    assert.equal(result.matches[0].status, 'synced')
})

test('persists the temporary name before upload and resumes a complete temporary video without retransmitting', async () => {
    const h = videoUploadHarness({ originalSize: null })
    const checkpoints = []
    await h.ctx.upload(h.result, '70', null, null, null, {
        signal: h.controller.signal,
        onCheckpoint: async () => {
            assert.equal(h.actions.length, 0)
            assert.match(h.result.uploadName, /\.syncing-/)
            checkpoints.push(h.result.uploadName)
        }
    })
    assert.equal(checkpoints.length, 1)
    const resumed = videoUploadHarness()
    resumed.result.uploadName = 'DSE-565.syncing-saved.mp4'
    resumed.rows.set('saved', api.normalize115File({ fid: 'saved', cid: '70', n: resumed.result.uploadName, s: 1024 }))
    assert.equal((await resumed.run()).sizeBytes, 1024)
    assert.equal(resumed.actions.some(a => a.type === 'upload'), false)
    assert.equal(resumed.rows.get('saved').name, 'DSE-565.mp4')
})

test('native upload deletes the zero-byte original before opening the picker without renaming it', async () => {
    const h = videoUploadHarness()
    const opened = []
    h.ctx.delete115LocalSyncFile = async remote => {
        assert.equal(remote.sizeBytes, 0)
        h.actions.push({ type: 'recycle', id: remote.fileId })
        h.rows.delete(remote.fileId)
    }
    h.ctx.unsafeWindow = { Core: { Upload: { Open(cid) {
        opened.push(cid)
        assert.equal(h.rows.has('old'), false)
        h.rows.set('native', api.normalize115File({ fid: 'native', cid, n: 'DSE-565.mp4', s: 1024 }))
    } } } }
    const remote = await h.ctx.upload(h.result, '70', null, null, null, {
        uploadMode: 'native', signal: h.controller.signal
    })
    assert.deepEqual(opened, ['70'])
    assert.equal(remote.sizeBytes, 1024)
    assert.deepEqual(h.actions.map(action => action.type), ['recycle'])
    assert.equal(h.rows.has('old'), false)
})

test('native upload removes an empty backup saved by a previous version before opening the picker', async () => {
    const h = videoUploadHarness()
    h.rows.get('old').name = 'DSE-565.empty-old.mp4'
    h.result.nativeEmptyFile = { ...h.rows.get('old') }
    h.ctx.delete115LocalSyncFile = async remote => {
        assert.equal(remote.sizeBytes, 0)
        h.rows.delete(remote.fileId)
    }
    let saved = false
    h.ctx.unsafeWindow = { Core: { Upload: { Open(cid) {
        assert.equal(h.rows.has('old'), false)
        assert.equal(saved, true)
        h.rows.set('native', api.normalize115File({ fid: 'native', cid, n: 'DSE-565.mp4', s: 1024 }))
    } } } }
    await h.ctx.upload(h.result, '70', null, null, null, {
        uploadMode: 'native',
        onCheckpoint: async () => { assert.equal(h.result.nativeEmptyFile, null); saved = true }
    })
    assert.equal(h.actions.some(action => action.type === 'rename'), false)
})

test('an unavailable native upload entry fails before renaming the empty video', async () => {
    const h = videoUploadHarness()
    h.ctx.unsafeWindow = {}
    await assert.rejects(h.ctx.upload(h.result, '70', null, null, null, { uploadMode: 'native' }), /uploadInterface/)
    assert.equal(h.rows.get('old').name, 'DSE-565.mp4')
    assert.equal(h.actions.length, 0)
})

test('cloud-only zero-byte scan traverses subfolders and recycling rechecks the current size', async () => {
    const folders = new Map([
        ['0', [api.normalize115File({ cid: '70', n: 'folder', pid: '0' })]],
        ['70', [
            api.normalize115File({ fid: '1', cid: '70', n: 'DSE-565.mp4', s: 0 }),
            api.normalize115File({ fid: '2', cid: '70', n: 'DSE-566.wmv', s: 2048 }),
            api.normalize115File({ fid: '3', cid: '70', n: 'DSE-567.mp4' }),
            api.normalize115File({ fid: '4', cid: '70', n: 'empty.srt', s: 0 })
        ]]
    ])
    const recycled = []
    const ctx = vm.createContext({
        DOMException,
        request115FolderChildren: async cid => folders.get(cid) || [],
        delete115LocalSyncFile: async item => recycled.push(item.fileId)
    })
    vm.runInContext(['is115ZeroByteVideo', 'scan115ZeroByteVideos', 'recycle115ZeroByteVideo'].map(getDeclaration).join('\n') + '\nglobalThis.scan = scan115ZeroByteVideos; globalThis.recycle = recycle115ZeroByteVideo;', ctx)
    const found = await ctx.scan('0')
    assert.equal(found.length, 1)
    assert.equal(found[0].name, 'DSE-565.mp4')
    assert.equal(found[0].parentCid, '70')
    const remote = folders.get('70')[0]
    remote.sizeBytes = 1024
    await assert.rejects(ctx.recycle(found[0]), /已变为非空/)
    assert.equal(recycled.length, 0)
    remote.sizeBytes = 0
    await ctx.recycle(found[0])
    assert.deepEqual(recycled, ['1'])
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(ctx.scan('0', null, controller.signal), error => error.name === 'AbortError')
})

test('directory reads page through all entries so empty videos beyond the first page are included', async () => {
    const offsets = []
    const ctx = vm.createContext({
        URLSearchParams,
        normalize115File: api.normalize115File,
        get115ListFromPayload: payload => payload.data,
        request115JsonWithPageFallback: async (method, url) => {
            const offset = Number(new URL(url).searchParams.get('offset'))
            offsets.push(offset)
            return { count: 1151, data: offset === 0
                ? Array.from({ length: 1150 }, (_, i) => ({ fid: String(i), n: i + '.txt', s: 12 }))
                : [{ fid: 'last', n: 'DSE-565.mp4', s: 0 }] }
        }
    })
    vm.runInContext(getDeclaration('request115FolderChildren') + '\nglobalThis.read = request115FolderChildren;', ctx)
    const rows = await ctx.read('70')
    assert.deepEqual(offsets, [0, 1150])
    assert.equal(rows.length, 1151)
    assert.equal(rows[1150].sizeBytes, 0)
})

test('healthy 115 sidebar checks leave the page DOM and layout untouched', () => {
    const card = { id: 'missav-115-local-sync-card' }
    const toggle = { id: 'missav-115-local-sync-toggle', dataset: { missavToggleGuard: '1' } }
    const ctx = vm.createContext({
        is115UserPage: () => true,
        document: { documentElement: {}, querySelectorAll(selector) {
            if (selector === '#missav-115-local-sync-card') return [card]
            if (selector === '#missav-115-local-sync-toggle') return [toggle]
            throw new Error('Unexpected whole-page work: ' + selector)
        } },
        window: { getComputedStyle() { throw new Error('Unexpected layout read') } },
        create115LocalSyncElement() { throw new Error('Unexpected panel recreation') }
    })
    vm.runInContext(getDeclaration('cleanup115LocalSyncUi') + getDeclaration('ensure115LocalSyncCard') + '\nfor (let i = 0; i < 100; i++) ensure115LocalSyncCard();', ctx)
})

test('115 cleanup targets known script IDs and preserves other page controls', () => {
    const card = {}, toggle = {}
    let removed = 0
    const obsolete = { remove() { removed += 1 } }
    const ctx = vm.createContext({ document: { querySelectorAll(selector) {
        assert.equal(selector, '#av-restore-btn, #av-main-panel, #missav-115-cloud-card, #missav-115-local-sync-card, #missav-115-local-sync-toggle')
        return [card, toggle, obsolete]
    } }, card, toggle })
    vm.runInContext(getDeclaration('cleanup115LocalSyncUi') + '\ncleanup115LocalSyncUi(card, toggle);', ctx)
    assert.equal(removed, 1)
})

test('native page updates do not schedule sidebar reconstruction while script controls are present', () => {
    let callback
    let schedules = 0
    let present = true
    const ctx = vm.createContext({
        is115UserPage: () => true,
        document: { documentElement: {}, getElementById() { return present ? {} : null } },
        window: { addEventListener() {} },
        ensure115LocalSyncCard() {},
        schedule115LocalSyncEnsure() { schedules += 1 },
        setInterval() { return 1 },
        MutationObserver: class { constructor(fn) { callback = fn } observe() {} }
    })
    vm.runInContext('let localSyncEnsureObserver = null; let localSyncEnsureInterval = null;\n' + getDeclaration('install115LocalSyncLifecycle') + '\ninstall115LocalSyncLifecycle();', ctx)
    callback([{ addedNodes: [{ id: '115-native-file-row' }, { id: '' }] }])
    assert.equal(schedules, 0)
    callback([{ addedNodes: [{ id: 'missav-115-local-sync-toggle' }] }])
    assert.equal(schedules, 1)
    present = false
    callback([{ addedNodes: [] }])
    assert.equal(schedules, 2)
})

test('refresh restores all upload modes without cloud queries, file reads or upload dialogs', async () => {
    const start = source.indexOf('        const refreshSyncTask = async (autoResume, savedState) => {')
    const end = source.indexOf('        state.refreshSyncTask = refreshSyncTask', start)
    assert.ok(start >= 0 && end > start)
    for (const [mode, hasTask] of ['web', 'script'].flatMap(mode => [[mode, true], [mode, false]])) {
        const item = { record: { name: 'DSE-565.mp4', kind: 'video', size: 1024 }, status: 'syncing' }
        const task = hasTask ? { items: [item], status: 'running', targetCid: '70' } : null
        let expensive = 0
        const state = { directories: [{}], uploadMode: mode, matches: [], renderCurrent() {}, setStatusCurrent(text) { state.message = text } }
        const expensiveCall = () => { expensive += 1; throw new Error('Startup must defer expensive work') }
        const ctx = vm.createContext({
            state, targetInput: { value: '' },
            updateButtons() {}, renderDirectories() {},
            loadLocalSyncDirectoryHandles: async () => [],
            loadLocalSyncTask: async () => task,
            loadLocalSyncScan: async () => ({ matches: [item] }),
            restoreLocalSyncTask: api.restoreLocalSyncTask,
            restoreLocalSyncScan: api.restoreLocalSyncScan,
            hydrateLocalSyncTask: expensiveCall, find115LocalSyncMatches: expensiveCall,
            syncItems: expensiveCall
        })
        await vm.runInContext(source.slice(start, end) + '\nrefreshSyncTask(true);', ctx)
        assert.equal(expensive, 0)
        assert.equal(state.matches.length, 1)
        assert.match(state.message, /已恢复上次列表/)
        assert.equal(state.taskLoading, false)
    }
})

test('a closed local-sync panel defers rendering a large restored file list', () => {
    const create = source.indexOf('    function create115LocalSyncElement(')
    const start = source.indexOf('        const render = () => {', create)
    const end = source.indexOf('        state.renderCurrent = render', start)
    let updates = 0
    const ctx = vm.createContext({
        card: { classList: { contains: () => true } },
        state: { matches: Array.from({ length: 10000 }, () => ({})) },
        updateButtons() { updates += 1 },
        list: { replaceChildren() { throw new Error('Unexpected hidden-list rebuild') } }
    })
    vm.runInContext(source.slice(start, end) + '\nrender();', ctx)
    assert.equal(updates, 1)
})

test('native upload calls the browser plugin directly when Core.Upload.Open is absent', () => {
    let config
    const plugin = { uploadBySelecting(value) {
        assert.equal(this, plugin)
        config = JSON.parse(decodeURI(value))
    } }
    const page = { uploadInterface: plugin }
    const ctx = vm.createContext({ unsafeWindow: page })
    vm.runInContext(getDeclaration('get115NativeUploadEntry') + '\nget115NativeUploadEntry().Open("70", false, "DSE-565 文件夹");', ctx)
    assert.deepEqual(config, { type: 2, cid: '70', cname: 'DSE-565 文件夹', gid: '1', group_id: '' })
})

test('native detection finds a same-origin child frame and skips inaccessible frames', () => {
    let called = false
    const inaccessible = new Proxy({}, { get() { throw new Error('cross origin') } })
    const child = { uploadInterface: { uploadBySelecting() { called = true } }, frames: [] }
    const top = { frames: [inaccessible, { frames: [child] }] }
    child.top = top
    const ctx = vm.createContext({ unsafeWindow: top })
    vm.runInContext(getDeclaration('get115NativeUploadEntry') + '\nget115NativeUploadEntry().Open("70");', ctx)
    assert.equal(called, true)
})

test('native detection prefers a client bridge in the parent over an old web wrapper', () => {
    let bridgeCalls = 0
    const parent = { Core: { Update115: { uploadBySelecting() { bridgeCalls += 1 } } } }
    const page = { parent, Core: { Upload: { Open() { throw new Error('should prefer the client') } } } }
    const ctx = vm.createContext({ unsafeWindow: page })
    vm.runInContext(getDeclaration('get115NativeUploadEntry') + '\nget115NativeUploadEntry().Open("70");', ctx)
    assert.equal(bridgeCalls, 1)
})

test('native detection keeps the old web wrapper receiver and handles cyclic frame graphs', () => {
    let called = false
    const wrapper = { Open() { assert.equal(this, wrapper); called = true } }
    const page = { Core: { Upload: wrapper }, frames: [] }
    page.top = page; page.parent = page; page.frames.push(page)
    const ctx = vm.createContext({ unsafeWindow: page })
    vm.runInContext(getDeclaration('get115NativeUploadEntry') + '\nget115NativeUploadEntry().Open("70");', ctx, { timeout: 1000 })
    assert.equal(called, true)
})
