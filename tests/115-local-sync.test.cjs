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
    async function runSyncItems(matches, targetCid) {
        const uploads = []
        const state = {
            directories: [{}], matches, folderPromises: new Map(), syncingItems: new Map(), syncing: false,
            renderCurrent() {}, setStatusCurrent(message, level) {
                state.message = message
                state.level = level
            }
        }
        const targetInput = { value: targetCid }
        const forceLeaseButton = { style: {} }
        const updateButtons = () => {}
        const isItemExcluded = item => Boolean(item.excluded)
        const saveLocalSyncTargetCid = () => true
        const notifyLocalSyncChanged = () => {}
        const uploadLocalSyncFile = async (item, cid, onProgress, replaceRemote) => {
            uploads.push({ name: item.record.name, cid, replaced: Boolean(replaceRemote) })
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
