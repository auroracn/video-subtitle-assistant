// ==UserScript==
// @name         视频字幕一体助手
// @namespace    local.missav.video-subtitle-assistant
// @version      2026.12.06.2
// @description  MissAV 视频最高分辨率下载、断点续传、115网盘番号查找、本地媒体字幕同步、磁力搜索与字幕搜索、预览、加载、倍速助手
// @author       local merge
// @license      MIT
// @run-at       document-start
// @match        *://missav.ws/*
// @match        *://missav.live/*
// @match        *://missav.ai/*
// @match        *://missav123.com/*
// @match        *://missav.fans/*
// @match        *://missav.media/*
// @connect      115.com
// @connect      webapi.115.com
// @connect      proapi.115.com
// @connect      uplb.115.com
// @connect      *.aliyuncs.com
// @connect      sukebei.nyaa.si
// @connect      nyaa.si
// @connect      torrentkitty.tv
// @connect      www.torrentkitty.tv
// @connect      btdig.com
// @connect      www.btdig.com
// @connect      javbus.com
// @connect      www.javbus.com
// @connect      tokyotosho.info
// @connect      www.tokyotosho.info
// @grant        GM_xmlhttpRequest
// @match        *://missav.*/*
// @match        *://missav.com/*
// @match        *://123av.*/*
// @match        *://123av.com/*
// @match        *://supjav.*/*
// @match        *://supjav.com/*
// @match        *://tktube.com/*
// @match        *://jav.guru/*
// @match        *://javtiful.com/*
// @match        *://kissjav.com/*
// @match        *://javmix.tv/*
// @match        *://vjav.com/*
// @match        *://javhd.today/*
// @match        *://javgg.net/*
// @match        *://javfc2.net/*
// @match        *://rou.video/*
// @match        *://www.papalah.com/*
// @match        *://91md.me/*
// @match        *://www.91porn.best/*
// @match        *://www.91porn.com/*
// @match        *://www.91pornn.com/*
// @match        *://cableav.video/*
// @match        *://avhub360.com/*
// @match        *://www.x1hub.com/*
// @match        *://taiav.com/*
// @match        *://mdtt.cc/*
// @match        *://115.com/*
// @match        *://*.115.com/*
// @exclude      *://*.115.com/bridge*
// @exclude      *://115.com/static/*
// @exclude      *://q.115.com/*
// @exclude      *://webapi.115.com/*
// @match        *://www.madou.io/*
// @match        *://91porna.com/*
// @require      https://cdn.jsdelivr.net/npm/mux.js@7.0.0/dist/mux.min.js
// @require      https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js
// @grant        GM_addStyle
// @grant        GM_openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      *
// @connect      xunlei.com
// @connect      api.sub-dog.top
// @connect      *.115.com
// ==/UserScript==

// ===== 视频发现助手 =====
(function () {
    if (/(^|\.)115\.com$/i.test(location.hostname) &&
        (window.top !== window || !/^(?:www\.)?115\.com$/i.test(location.hostname))) return
    const VIDEO_SCRIPT_VERSION = '2026.12.06.2'
    console.log('[MissAV 下载] 脚本版本 ' + VIDEO_SCRIPT_VERSION + ' 已加载')
    function fetchTextViaGM(url, signal) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('脚本缺少 GM_xmlhttpRequest 权限，无法切换播放列表通道'))
                return
            }
            let settled = false
            let handle = null
            const onAbort = () => {
                try { handle && handle.abort && handle.abort() } catch (_) {}
                finish(reject, new DOMException('下载已取消', 'AbortError'))
            }
            const finish = (fn, value) => {
                if (settled) return
                settled = true
                if (signal) signal.removeEventListener('abort', onAbort)
                fn(value)
            }
            if (signal) {
                if (signal.aborted) { onAbort(); return }
                signal.addEventListener('abort', onAbort, { once: true })
            }
            try {
                handle = GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    headers: { 'Accept': '*/*', 'Referer': location.origin + '/' },
                    // 携带目标域 cookie：Cloudflare 的 __cf_bm 校验需要它。
                    anonymous: false,
                    timeout: 30000,
                    onload: res => {
                        const status = Number(res && res.status) || 0
                        const challenge = /^cf-mitigated:\s*challenge\s*$/im.test(res?.responseHeaders || '')
                        if (status < 200 || status >= 300 || challenge) {
                            finish(reject, makeVideoPlaylistError(status, challenge))
                        } else {
                            finish(resolve, String((res && res.responseText) || ''))
                        }
                    },
                    onerror: () => finish(reject, new Error('获取播放列表失败：油猴通道网络错误')),
                    ontimeout: () => finish(reject, new Error('获取播放列表失败：油猴通道超时')),
                    onabort: () => finish(reject, new DOMException('下载已取消', 'AbortError'))
                })
            } catch (error) {
                finish(reject, error)
            }
        })
    }

    function makeVideoPlaylistError(status, challenge) {
        const error = new Error('获取播放列表失败：HTTP ' + status)
        error.status = status
        error.challenge = Boolean(challenge)
        return error
    }

    function isVideoAccessDenied(error) {
        return [401, 429].includes(error && error.status) || Boolean(error && error.challenge)
    }

    function isVideoVariantUnavailable(error) {
        return !isVideoAccessDenied(error) && [403, 404, 416].includes(error && error.status)
    }

    async function fetchVideoList(url, signal) {
        console.log('fetch url :', url)
        // 播放列表必须回源：命中浏览器/CDN 缓存会拿回旧签名，403 永远换不掉。
        const options = {
            cache: 'no-store',
            credentials: 'omit',
            referrer: location.href,
            referrerPolicy: 'no-referrer-when-downgrade'
        }
        if (signal) options.signal = signal
        let response
        try {
            response = await fetch(url, options)
        } catch (error) {
            if (signal && signal.aborted) throw error
            console.warn('[MissAV 下载] 播放列表 fetch 失败，切换油猴通道：', error)
            return fetchTextViaGM(url, signal)
        }
        const challenge = response.headers.get('cf-mitigated') === 'challenge'
        if (!response.ok || challenge) throw makeVideoPlaylistError(response.status, challenge)
        const text = await response.text()
        return text
    }
    // 分片保存到用户选择的本地目录，IndexedDB 只保存任务索引和目录授权。
    const VIDEO_CACHE_DB = 'missav-video-download-cache-v2'
    const VIDEO_CACHE_DB_VERSION = 2
    const VIDEO_JOB_STORE = 'jobs'
    const VIDEO_SEGMENT_STORE = 'segments'
    const VIDEO_SETTINGS_STORE = 'settings'
    const VIDEO_CACHE_DIRECTORY_KEY = 'directory-handle'
    const VIDEO_DOWNLOAD_CONCURRENCY = 4
    const VIDEO_RETRY_BASE_DELAY = 1500
    const VIDEO_RETRY_MAX_DELAY = 30000
    const VIDEO_NON_RETRYABLE_MAX_ATTEMPTS = 3
    // 已过期的分片 URL 可以在原清晰度重新读取播放列表。
    const VIDEO_AUTH_STATUSES = [410]
    const VIDEO_AUTH_RETRY_MAX_ATTEMPTS = 8
    const VIDEO_AUTH_COOLDOWN_MS = 2500
    const VIDEO_TRANSPORTS = ['fetch', 'gm', 'gm-plain']
    const VIDEO_PLAYLIST_REFRESH_INTERVAL = 8 * 60 * 1000
    const VIDEO_PLAYLIST_REFRESH_MIN_GAP = 8000
    const VIDEO_PLAYLIST_FORCE_MIN_GAP = 1200
    const VIDEO_HISTORY_PAGE_SIZE = 3
    const activeVideoDownloads = new Map()
    const VIDEO_SYNC_CHANNEL = 'missav-video-download-sync-v1'
    const videoHistoryControls = new Set()
    let videoSyncChannel = null

    function refreshRegisteredVideoHistories() {
        for (const entry of Array.from(videoHistoryControls)) {
            refreshVideoCacheSummary(entry.fileInfo, entry.controls).catch(() => {})
        }
    }

    function ensureVideoSyncChannel() {
        if (videoSyncChannel || typeof BroadcastChannel !== 'function') return videoSyncChannel
        try {
            videoSyncChannel = new BroadcastChannel(VIDEO_SYNC_CHANNEL)
            videoSyncChannel.addEventListener('message', event => {
                const data = event && event.data || {}
                if (data.type === 'video-cache-changed') refreshRegisteredVideoHistories()
            })
        } catch (error) {
            videoSyncChannel = null
            console.warn('[MissAV 下载] 当前浏览器不支持窗口间历史同步：', error)
        }
        return videoSyncChannel
    }

    function registerVideoHistoryControls(fileInfo, controls) {
        const entry = { fileInfo: fileInfo, controls: controls }
        videoHistoryControls.add(entry)
        ensureVideoSyncChannel()
    }

    function notifyVideoCacheChanged(action, jobId) {
        const channel = ensureVideoSyncChannel()
        if (!channel) return
        try {
            channel.postMessage({
                type: 'video-cache-changed',
                action: action,
                jobId: jobId || '',
                at: Date.now()
            })
        } catch (error) {
            console.warn('[MissAV 下载] 窗口间历史同步通知失败：', error)
        }
    }

    function openVideoCacheDb() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(VIDEO_CACHE_DB, VIDEO_CACHE_DB_VERSION)
            request.onupgradeneeded = () => {
                const db = request.result
                if (!db.objectStoreNames.contains(VIDEO_JOB_STORE)) {
                    db.createObjectStore(VIDEO_JOB_STORE, { keyPath: 'id' })
                }
                if (!db.objectStoreNames.contains(VIDEO_SEGMENT_STORE)) {
                    db.createObjectStore(VIDEO_SEGMENT_STORE, { keyPath: ['jobId', 'index'] })
                }
                if (!db.objectStoreNames.contains(VIDEO_SETTINGS_STORE)) {
                    db.createObjectStore(VIDEO_SETTINGS_STORE)
                }
            }
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error || new Error('无法打开下载缓存'))
        })
    }

    function runVideoCacheTransaction(stores, mode, operation) {
        return openVideoCacheDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(stores, mode)
            let result
            let settled = false
            const closeAndReject = (error) => {
                if (settled) return
                settled = true
                db.close()
                reject(error || new Error('下载缓存操作失败'))
            }
            tx.onerror = () => closeAndReject(tx.error)
            tx.onabort = () => closeAndReject(tx.error)
            tx.oncomplete = () => {
                if (settled) return
                settled = true
                let value = result
                try {
                    if (result && 'result' in result) value = result.result
                } catch (error) {
                    db.close()
                    reject(error)
                    return
                }
                db.close()
                resolve(value)
            }
            try {
                const handles = Array.isArray(stores)
                    ? stores.map(name => tx.objectStore(name))
                    : tx.objectStore(stores)
                result = Array.isArray(handles)
                    ? operation(...handles)
                    : operation(handles)
            } catch (error) {
                closeAndReject(error)
            }
        }))
    }

    function videoJobId(playlistUrl, filename, segmentSignature) {
        return playlistUrl + '|' + filename + (segmentSignature ? '|segments:' + segmentSignature : '')
    }

    function videoCacheSegmentFileName(jobId, index) {
        let first = 2166136261
        let second = 2654435761
        const text = String(jobId || '')
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i)
            first = Math.imul(first ^ code, 16777619)
            second = Math.imul(second ^ (code + i + 1), 2246822519)
        }
        const left = (first >>> 0).toString(16).padStart(8, '0')
        const right = (second >>> 0).toString(16).padStart(8, '0')
        return 'missav-' + left + right + '-' + String(Number(index) || 0) + '.part'
    }

    function saveVideoCacheDirectoryHandle(handle) {
        return runVideoCacheTransaction(VIDEO_SETTINGS_STORE, 'readwrite', store => {
            return store.put({ handle: handle, name: String(handle && handle.name || '') }, VIDEO_CACHE_DIRECTORY_KEY)
        })
    }

    function getVideoCacheDirectoryHandle() {
        return runVideoCacheTransaction(VIDEO_SETTINGS_STORE, 'readonly', store => {
            return store.get(VIDEO_CACHE_DIRECTORY_KEY)
        }).then(value => value && value.handle ? value.handle : null)
    }

    async function hasVideoCacheDirectoryPermission(handle, requestPermission) {
        if (!handle) return false
        try {
            if (typeof handle.queryPermission === 'function' &&
                await handle.queryPermission({ mode: 'readwrite' }) === 'granted') return true
            if (!requestPermission || typeof handle.requestPermission !== 'function') return false
            return await handle.requestPermission({ mode: 'readwrite' }) === 'granted'
        } catch (error) {
            return false
        }
    }

    async function chooseVideoCacheDirectory(controls) {
        if (typeof window.showDirectoryPicker !== 'function') {
            throw new Error('当前浏览器不支持选择本地缓存目录，请使用支持 File System Access API 的 Chrome 或 115 浏览器')
        }
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' })
        if (!handle) throw new Error('没有选择缓存目录')
        if (!await hasVideoCacheDirectoryPermission(handle, true)) {
            throw new Error('没有获得缓存目录的读写权限')
        }
        await saveVideoCacheDirectoryHandle(handle)
        if (controls && controls.cacheDirectoryHint) {
            controls.cacheDirectoryHint.textContent = '缓存目录：' + (handle.name || '已选择目录')
        }
        return handle
    }

    async function resolveVideoCacheDirectory(job, requestPermission, controls) {
        let handle = job && job.cacheDirectoryHandle
        if (!handle) handle = await getVideoCacheDirectoryHandle()
        if (!handle) {
            if (!requestPermission) return null
            return chooseVideoCacheDirectory(controls)
        }
        if (!await hasVideoCacheDirectoryPermission(handle, requestPermission)) {
            if (!requestPermission) return null
            throw new Error('缓存目录授权已失效，请重新设置缓存目录')
        }
        return handle
    }

    function saveVideoJob(job) {
        return runVideoCacheTransaction(VIDEO_JOB_STORE, 'readwrite', store => store.put(job))
    }

    function getVideoJob(jobId) {
        return runVideoCacheTransaction(VIDEO_JOB_STORE, 'readonly', store => store.get(jobId))
    }

    function getAllVideoJobs() {
        return runVideoCacheTransaction(VIDEO_JOB_STORE, 'readonly', store => store.getAll())
            .then(items => Array.isArray(items) ? items : [])
    }

    // 源站换 CDN 后播放列表 URL 变化会让 jobId 漂移；按番号+分片数找回旧任务，
    // 直接沿用旧 id，缓存目录里的分片文件与索引都不用迁移。
    async function reconcileVideoJobId(fileInfo) {
        const current = await getVideoJob(fileInfo.jobId).catch(() => null)
        if (current) return
        const jobs = await getAllVideoJobs().catch(() => [])
        const legacy = jobs.find(job => job && job.filename === fileInfo.filename &&
            Number(job.total) === Number(fileInfo.segments.length) &&
            (job.segmentSignature || (job.segments?.length && videoSegmentSignature(job.segments))) === fileInfo.segmentSignature)
        if (!legacy) return
        fileInfo.jobId = legacy.id
        console.warn('[MissAV 下载] 源站地址变化，沿用已有缓存任务：' + legacy.id)
    }

    async function saveVideoSegment(job, index, blob) {
        const directory = job && job.cacheDirectoryHandle
        if (!directory) throw new Error('没有设置视频缓存目录')
        const fileName = videoCacheSegmentFileName(job.id, index)
        const fileHandle = await directory.getFileHandle(fileName, { create: true })
        const writable = await fileHandle.createWritable()
        try {
            await writable.write(blob)
            await writable.close()
        } catch (error) {
            try { await writable.abort() } catch (abortError) {}
            throw error
        }
        return runVideoCacheTransaction(VIDEO_SEGMENT_STORE, 'readwrite', store => {
            return store.put({
                jobId: job.id,
                index: index,
                fileName: fileName,
                size: Number(blob && blob.size) || 0,
                storage: 'filesystem'
            })
        })
    }

    function videoSegmentRange(segment, useRange) {
        if (!useRange) return null
        const hasRange = Number.isFinite(segment && segment.rangeStart) &&
            Number.isFinite(segment && segment.rangeEnd) &&
            segment.rangeEnd >= segment.rangeStart
        if (!hasRange) return null
        return {
            header: 'bytes=' + segment.rangeStart + '-' + segment.rangeEnd,
            start: segment.rangeStart,
            end: segment.rangeEnd,
            length: segment.rangeEnd - segment.rangeStart + 1
        }
    }

    function makeVideoSegmentError(segment, status, detail, challenge) {
        const segmentNumber = (segment.index || 0) + 1
        const error = new Error('第 ' + segmentNumber + ' 个分片下载失败：HTTP ' + status +
            (detail ? '：' + detail : ''))
        error.status = status
        error.challenge = challenge
        error.bucketPunished = /<Code>\s*BucketPunish\s*<\/Code>/i.test(detail || '')
        error.authFailure = VIDEO_AUTH_STATUSES.includes(status)
        error.retryable = !error.bucketPunished && [408, 425, 429, 500, 502, 503, 504].includes(status)
        if (error.authFailure || isVideoAccessDenied(error)) {
            // 便于事后确认是签名过期还是防盗链：只打印去掉查询参数的路径，不落敏感 token。
            console.warn('[MissAV 下载] 分片 ' + segmentNumber + ' HTTP ' + status +
                ' · 路径 ' + stableVideoSegmentUrl(segment.url) + ' · 响应 ' + detail)
        }
        return error
    }

    function normalizeVideoSegmentBlob(segment, blob, status, range) {
        let output = blob
        if (range) {
            if (status !== 206) {
                // 有些 CDN 会忽略 Range 请求并返回 200，此时从完整响应中截取目标区间。
                if (output.size >= range.end + 1) {
                    output = output.slice(range.start, range.end + 1, output.type)
                } else if (output.size !== range.length) {
                    throw new Error('第 ' + ((segment.index || 0) + 1) + ' 个分片的字节范围无效')
                }
            }
            if (output.size !== range.length) {
                throw new Error('第 ' + ((segment.index || 0) + 1) + ' 个分片长度不完整')
            }
        }
        return output
    }

    async function fetchVideoSegmentFetch(segment, signal) {
        const range = videoSegmentRange(segment, true)
        const options = { signal: signal }
        if (range) options.headers = { Range: range.header }
        const response = await fetch(segment.url, options)
        const challenge = response.headers.get('cf-mitigated') === 'challenge'
        if (!response.ok || challenge) {
            let detail = ''
            try {
                const text = await response.text()
                detail = String(text || '').replace(/\s+/g, ' ').slice(0, 160)
            } catch (_) {}
            throw makeVideoSegmentError(segment, response.status, detail, challenge)
        }
        const blob = await response.blob()
        return normalizeVideoSegmentBlob(segment, blob, response.status, range)
    }

    async function fetchVideoSegmentFromBrowserCache(segment, signal) {
        const range = videoSegmentRange(segment, true)
        const options = { signal: signal, cache: 'force-cache' }
        if (range) options.headers = { Range: range.header }
        const response = await fetch(segment.url, options)
        if (!response.ok) {
            let detail = ''
            try { detail = String(await response.text()).replace(/\s+/g, ' ').slice(0, 160) } catch (_) {}
            throw makeVideoSegmentError(segment, response.status, detail)
        }
        return normalizeVideoSegmentBlob(segment, await response.blob(), response.status, range)
    }

    function fetchVideoSegmentGM(segment, signal, withReferer) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('脚本缺少 GM_xmlhttpRequest 权限，无法切换下载通道'))
                return
            }
            const range = videoSegmentRange(segment, true)
            const headers = { 'Accept': '*/*' }
            if (withReferer) headers['Referer'] = location.origin + '/'
            if (range) headers['Range'] = range.header
            let settled = false
            let handle = null
            const onAbort = () => {
                try { handle && handle.abort && handle.abort() } catch (_) {}
                finish(reject, new DOMException('下载已取消', 'AbortError'))
            }
            const finish = (fn, value) => {
                if (settled) return
                settled = true
                if (signal) signal.removeEventListener('abort', onAbort)
                fn(value)
            }
            if (signal) {
                if (signal.aborted) { onAbort(); return }
                signal.addEventListener('abort', onAbort, { once: true })
            }
            try {
                handle = GM_xmlhttpRequest({
                    method: 'GET',
                    url: segment.url,
                    headers: headers,
                    // 携带目标域 cookie（如 Cloudflare __cf_bm），否则分片请求会被 WAF 判为机器人。
                    anonymous: false,
                    responseType: 'arraybuffer',
                    timeout: 60000,
                    onload: res => {
                        const status = Number(res && res.status) || 0
                        const challenge = /^cf-mitigated:\s*challenge\s*$/im.test(res?.responseHeaders || '')
                        if (status < 200 || status >= 300 || challenge) {
                            let detail = ''
                            try {
                                const bytes = res?.response
                                if (bytes) detail = new TextDecoder().decode(bytes.slice(0, 1024)).replace(/\s+/g, ' ').slice(0, 160)
                            } catch (_) {}
                            finish(reject, makeVideoSegmentError(segment, status, detail, challenge))
                            return
                        }
                        try {
                            const blob = new Blob([res.response], { type: 'video/mp2t' })
                            finish(resolve, normalizeVideoSegmentBlob(segment, blob, status, range))
                        } catch (error) {
                            finish(reject, error)
                        }
                    },
                    onerror: () => finish(reject, new Error('第 ' + ((segment.index || 0) + 1) + ' 个分片下载失败：油猴通道网络错误')),
                    ontimeout: () => finish(reject, new Error('第 ' + ((segment.index || 0) + 1) + ' 个分片下载失败：油猴通道超时')),
                    onabort: () => finish(reject, new DOMException('下载已取消', 'AbortError'))
                })
            } catch (error) {
                finish(reject, error)
            }
        })
    }

    function fetchVideoSegment(segment, signal, transport) {
        if (transport === 'gm') return fetchVideoSegmentGM(segment, signal, true)
        if (transport === 'gm-plain') return fetchVideoSegmentGM(segment, signal, false)
        return fetchVideoSegmentFetch(segment, signal)
    }

    async function fetchVideoSegmentFromAlternates(segment, runtime, controls, workerId) {
        for (const url of segment.alternateUrls || []) {
            const alternateSegment = Object.assign({}, segment, { url: url, alternateUrls: [] })
            for (const transport of VIDEO_TRANSPORTS) {
                if (runtime.controller.signal.aborted) throw new DOMException('下载已取消', 'AbortError')
                if (runtime.connectionMonitor) {
                    const connection = runtime.connectionMonitor.active.get(String(workerId || 1))
                    if (connection) {
                        connection.state = '尝试同片段其他尺寸'
                        connection.transport = transport
                        connection.host = getVideoConnectionHost(url)
                    }
                    runtime.connectionMonitor.lastError = '当前片段路径不可用，正在尝试同片段的其他尺寸'
                    updateVideoConnectionMonitor(controls, runtime)
                }
                try {
                    const blob = await fetchVideoSegment(alternateSegment, runtime.controller.signal, transport)
                    console.info('[MissAV 下载] 分片 ' + (Number(segment.index) + 1) + ' 切换到匹配的其他尺寸成功')
                    return blob
                } catch (error) {
                    if (runtime.controller.signal.aborted) throw error
                    if (isVideoAccessDenied(error)) throw error
                }
            }
        }
        return null
    }

    function waitVideoRetry(delay, signal) {
        return new Promise((resolve, reject) => {
            if (signal && signal.aborted) {
                reject(new DOMException('下载已取消', 'AbortError'))
                return
            }
            let timer = null
            const onAbort = () => {
                if (timer) clearTimeout(timer)
                signal && signal.removeEventListener('abort', onAbort)
                reject(new DOMException('下载已取消', 'AbortError'))
            }
            timer = setTimeout(() => {
                signal && signal.removeEventListener('abort', onAbort)
                resolve()
            }, delay)
            signal && signal.addEventListener('abort', onAbort, { once: true })
        })
    }

    function getVideoConnectionHost(url) {
        try { return new URL(url, location.href).host || '未知主机' } catch (error) { return '未知主机' }
    }

    function updateVideoConnectionMonitor(controls, runtime) {
        if (!controls || !controls.connectionSummary || !controls.connectionDetails) return
        const monitor = runtime && runtime.connectionMonitor
        if (!monitor) {
            controls.connectionSummary.textContent = '连接监控：下载开始后显示'
            controls.connectionDetails.textContent = '点击下载后，这里会显示并发连接、当前分片、重试次数和失败连接。'
            return
        }
        const active = Array.from(monitor.active.values())
        const phase = monitor.phase || (active.length ? '下载中' : '等待连接')
        controls.connectionSummary.textContent = 'v' + VIDEO_SCRIPT_VERSION + ' · ' + phase + ' · 连接 ' + active.length + '/' + VIDEO_DOWNLOAD_CONCURRENCY +
            ' · 已完成 ' + monitor.completed + '/' + monitor.total +
            ' · 重试 ' + monitor.retries + ' · 失败 ' + monitor.failures.length
        const lines = active.map(item => '连接' + item.workerId + '：分片 ' + (item.index + 1) +
            ' · ' + item.state + ' · ' + item.host +
            (item.transport && item.transport !== 'fetch' ? ' · 通道' + item.transport : '') +
            (item.attempt > 0 ? ' · 第' + item.attempt + '次' : ''))
        if (monitor.lastError) lines.push('最近错误：' + monitor.lastError)
        if (monitor.failures.length) {
            const lastFailure = monitor.failures[monitor.failures.length - 1]
            lines.push('最近失败：分片 ' + (lastFailure.index + 1) + ' · ' + lastFailure.message)
        }
        controls.connectionDetails.textContent = lines.length
            ? lines.join('\n')
            : (monitor.phase === '已完成' ? '所有分片连接已完成。' : '当前没有活动连接。')
    }

    async function waitVideoAuthCooldown(runtime) {
        const until = (runtime && runtime.authCooldownUntil) || 0
        const remaining = until - Date.now()
        if (remaining > 0) {
            await waitVideoRetry(Math.min(remaining, 5000), runtime.controller.signal)
        }
    }

    async function fetchVideoSegmentWithRetry(segment, runtime, controls, workerId) {
        let attempt = 0
        let transportIndex = 0
        const monitor = runtime.connectionMonitor
        const connectionId = String(workerId || 1)
        if (monitor) {
            monitor.active.set(connectionId, {
                workerId: connectionId,
                index: Number(segment.index) || 0,
                host: getVideoConnectionHost(segment.url),
                state: '请求中',
                transport: VIDEO_TRANSPORTS[0],
                attempt: 0
            })
            updateVideoConnectionMonitor(controls, runtime)
        }
        try {
            while (!runtime.clearing) {
                // 出现 403 后所有连接一起冷却，避免一边被限流一边继续猛打 CDN。
                await waitVideoAuthCooldown(runtime)
                // 长时间下载时主动轮换播放列表签名，避免后段分片地址集体过期。
                if (runtime.refreshPlaylist) {
                    try { await runtime.refreshPlaylist(false) } catch (_) {}
                }
                const transport = VIDEO_TRANSPORTS[transportIndex]
                if (monitor) {
                    const connection = monitor.active.get(connectionId)
                    if (connection) {
                        connection.transport = transport
                        connection.host = getVideoConnectionHost(segment.url)
                    }
                }
                try {
                    const result = await fetchVideoSegment(segment, runtime.controller.signal, transport)
                    if (transportIndex > 0) {
                        console.log('[MissAV 下载] 分片 ' + ((segment.index || 0) + 1) +
                            ' 通过通道 ' + transport + ' 下载成功')
                    }
                    if (monitor) {
                        monitor.completed += 1
                        const connection = monitor.active.get(connectionId)
                        if (connection) connection.state = '已完成'
                    }
                    return result
                } catch (error) {
                    if (runtime.clearing || runtime.controller.signal.aborted) throw error
                    if (error && error.status === 403 && transportIndex < VIDEO_TRANSPORTS.length - 1) {
                        transportIndex++
                        const nextTransport = VIDEO_TRANSPORTS[transportIndex]
                        if (monitor) {
                            const connection = monitor.active.get(connectionId)
                            if (connection) {
                                connection.state = '切换请求通道'
                                connection.transport = nextTransport
                            }
                            monitor.lastError = '当前请求通道返回 HTTP 403，切换到 ' + nextTransport + ' 重试'
                            updateVideoConnectionMonitor(controls, runtime)
                        }
                        controls.progress.textContent = '分片 ' + ((segment.index || 0) + 1) +
                            ' 的当前请求通道返回 HTTP 403，正在切换到 ' + nextTransport + ' 重试'
                        await waitVideoRetry(500, runtime.controller.signal)
                        continue
                    }
                    if (isVideoVariantUnavailable(error) && segment.alternateUrls && segment.alternateUrls.length) {
                        const alternateBlob = await fetchVideoSegmentFromAlternates(segment, runtime, controls, workerId)
                        if (alternateBlob) {
                            if (monitor) {
                                monitor.completed += 1
                                const connection = monitor.active.get(connectionId)
                                if (connection) connection.state = '已完成（替代尺寸）'
                            }
                            return alternateBlob
                        }
                    }
                    if (isVideoAccessDenied(error) || isVideoVariantUnavailable(error)) throw error
                    attempt++
                    const authFailure = Boolean(error && error.authFailure)
                    const retryable = error.retryable !== false
                    const delay = Math.min(
                        VIDEO_RETRY_MAX_DELAY,
                        VIDEO_RETRY_BASE_DELAY * Math.pow(2, Math.min(attempt - 1, 5))
                    )
                    const maxAttempts = authFailure
                        ? VIDEO_AUTH_RETRY_MAX_ATTEMPTS
                        : (retryable ? Infinity : VIDEO_NON_RETRYABLE_MAX_ATTEMPTS)
                    let stateText = '等待重试'
                    let waitMs = delay
                    let hint = '网络波动，'
                    const segmentNumber = (segment.index || 0) + 1
                    if (authFailure) {
                        // 每次 403 都强制回源换签；地址确实变了才回到原通道，否则切换请求通道。
                        let refreshed = false
                        let changed = 0
                        let throttled = false
                        if (runtime.refreshPlaylist) {
                            try {
                                const refreshResult = await runtime.refreshPlaylist(true)
                                refreshed = Boolean(refreshResult && refreshResult.refreshed)
                                changed = Number(refreshResult && refreshResult.changed) || 0
                                throttled = Boolean(refreshResult && refreshResult.throttled)
                            } catch (refreshError) {
                                console.warn('[MissAV 下载] 播放列表刷新失败：', refreshError)
                            }
                        }
                        runtime.authCooldownUntil = Date.now() + VIDEO_AUTH_COOLDOWN_MS
                        if (refreshed && changed > 0) {
                            transportIndex = 0
                            stateText = '换签重试'
                            waitMs = 800
                            hint = '已换签 ' + changed + ' 个地址，'
                        } else if (throttled) {
                            // 并发 403 已被合并成同一次刷新，先等它落地，不要误判成防盗链。
                            stateText = '等待换签'
                            waitMs = VIDEO_PLAYLIST_FORCE_MIN_GAP
                            hint = '换签请求已合并，稍后重试，'
                        } else {
                            transportIndex = Math.min(transportIndex + 1, VIDEO_TRANSPORTS.length - 1)
                            stateText = '换通道重试'
                            waitMs = Math.min(3000, delay)
                            hint = refreshed
                                ? '播放列表地址未变化（疑似防盗链/频控），切换油猴通道，'
                                : '播放列表未能刷新，切换油猴通道，'
                            console.warn('[MissAV 下载] 分片 ' + segmentNumber + ' HTTP ' +
                                (error.status || '未知') + ' · ' + hint + '通道 ' + VIDEO_TRANSPORTS[transportIndex])
                        }
                    }
                    if (monitor) {
                        const connection = monitor.active.get(connectionId)
                        if (connection) {
                            connection.state = stateText
                            connection.attempt = attempt
                            connection.host = getVideoConnectionHost(segment.url)
                        }
                        monitor.retries += 1
                        monitor.lastError = '分片 ' + segmentNumber + '：' + (error.message || error)
                        updateVideoConnectionMonitor(controls, runtime)
                    }
                    controls.progress.textContent = '第 ' + segmentNumber + ' 个分片' +
                        (authFailure ? '地址失效（HTTP ' + (error.status || '未知') + '），' + hint : hint) +
                        Math.ceil(waitMs / 1000) + ' 秒后重试（第 ' + attempt + ' 次）'
                    if (attempt >= maxAttempts) {
                        if (monitor) monitor.failures.push({ index: Number(segment.index) || 0, message: error.message || String(error) })
                        throw error
                    }
                    await waitVideoRetry(waitMs, runtime.controller.signal)
                    if (monitor) {
                        const connection = monitor.active.get(connectionId)
                        if (connection) connection.state = '请求中'
                        updateVideoConnectionMonitor(controls, runtime)
                    }
                }
            }
            throw new Error('下载已取消')
        } finally {
            if (monitor) {
                monitor.active.delete(connectionId)
                updateVideoConnectionMonitor(controls, runtime)
            }
        }
    }

    function getVideoSegmentRecord(jobId, index) {
        return runVideoCacheTransaction(VIDEO_SEGMENT_STORE, 'readonly', store => {
            return store.get([jobId, index])
        })
    }

    async function getVideoSegment(jobId, index) {
        const item = await getVideoSegmentRecord(jobId, index)
        if (!item) return null
        if (!item.fileName) return item.blob || null
        const job = await getVideoJob(jobId)
        const directory = job && job.cacheDirectoryHandle
        if (!directory) throw new Error('缓存目录授权已失效，无法读取第 ' + (Number(index) + 1) + ' 个分片')
        const fileHandle = await directory.getFileHandle(item.fileName, { create: false })
        return fileHandle.getFile()
    }

    function getVideoSegmentIndexes(jobId) {
        const range = IDBKeyRange.bound([jobId, 0], [jobId, Number.MAX_SAFE_INTEGER])
        return runVideoCacheTransaction(VIDEO_SEGMENT_STORE, 'readonly', store => {
            return store.getAllKeys(range)
        }).then(keys => (keys || []).map(key => key[1]))
    }

    function getVideoSegmentRecords(jobId) {
        const range = IDBKeyRange.bound([jobId, 0], [jobId, Number.MAX_SAFE_INTEGER])
        return runVideoCacheTransaction(VIDEO_SEGMENT_STORE, 'readonly', store => store.getAll(range))
    }

    async function migrateVideoCacheToDirectory(job, directory, controls, runtime) {
        const records = await getVideoSegmentRecords(job.id)
        const legacyRecords = records.filter(record => record && record.blob)
        for (let i = 0; i < legacyRecords.length; i++) {
            if (runtime && isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
            const record = legacyRecords[i]
            const migrationJob = { id: job.id, cacheDirectoryHandle: directory }
            await saveVideoSegment(migrationJob, record.index, record.blob)
            if (controls && controls.progress) {
                controls.progress.textContent = '正在迁移旧缓存 ' + (i + 1) + '/' + legacyRecords.length + ' 个分片'
            }
        }
    }

    async function prepareVideoCacheJob(job, controls, requestPermission, runtime) {
        const directory = await resolveVideoCacheDirectory(job, requestPermission, controls)
        if (!directory) return null
        const records = await getVideoSegmentRecords(job.id)
        const needsMigration = records.some(record => record && record.blob)
        job.cacheDirectoryHandle = directory
        job.cacheDirectoryName = String(directory.name || '')
        job.cacheStorage = 'filesystem'
        if (needsMigration) await saveVideoJob(job)
        if (needsMigration) await migrateVideoCacheToDirectory(job, directory, controls, runtime)
        return directory
    }

    async function removeVideoCacheFiles(job, records) {
        const directory = job && job.cacheDirectoryHandle
        if (!directory) return
        for (const record of records || []) {
            if (!record || !record.fileName) continue
            try {
                await directory.removeEntry(record.fileName)
            } catch (error) {
                if (error && error.name === 'NotFoundError') continue
                throw error
            }
        }
    }

    async function clearVideoJob(jobId) {
        const job = await getVideoJob(jobId)
        const records = await getVideoSegmentRecords(jobId)
        await removeVideoCacheFiles(job, records)
        const range = IDBKeyRange.bound([jobId, 0], [jobId, Number.MAX_SAFE_INTEGER])
        return runVideoCacheTransaction([VIDEO_JOB_STORE, VIDEO_SEGMENT_STORE], 'readwrite', (jobs, segments) => {
            jobs.delete(jobId)
            segments.delete(range)
        })
    }

    function getVideoCacheOverview() {
        return runVideoCacheTransaction([VIDEO_JOB_STORE, VIDEO_SEGMENT_STORE], 'readonly', (jobsStore, segmentsStore) => {
            const overview = { jobs: [], bytes: 0, segments: 0, bytesByJob: new Map() }
            const jobsById = new Map()
            const jobsRequest = jobsStore.openCursor()
            jobsRequest.onsuccess = () => {
                const cursor = jobsRequest.result
                if (!cursor) return
                const job = { ...cursor.value, bytes: 0, cachedSegments: 0 }
                jobsById.set(job.id, job)
                overview.jobs.push(job)
                cursor.continue()
            }
            const segmentsRequest = segmentsStore.openCursor()
            segmentsRequest.onsuccess = () => {
                const cursor = segmentsRequest.result
                if (!cursor) return
                const record = cursor.value || {}
                const size = Number(record.size) || (record.blob && Number(record.blob.size)) || 0
                overview.bytes += size
                overview.segments += 1
                overview.bytesByJob.set(record.jobId, (overview.bytesByJob.get(record.jobId) || 0) + size)
                const job = jobsById.get(record.jobId)
                if (job) job.cachedSegments += 1
                cursor.continue()
            }
            return { result: overview }
        }).then(async overview => {
            overview.jobs.forEach(job => { job.bytes = overview.bytesByJob.get(job.id) || 0 })
            overview.bytesByJob.clear()
            delete overview.bytesByJob
            if (navigator.storage && typeof navigator.storage.estimate === 'function') {
                try {
                    const estimate = await navigator.storage.estimate()
                    overview.quota = Number(estimate.quota) || 0
                    overview.usage = Number(estimate.usage) || 0
                    overview.usageRatio = overview.quota > 0 ? overview.usage / overview.quota : 0
                } catch (error) {
                    overview.quota = 0
                    overview.usage = 0
                    overview.usageRatio = 0
                }
            }
            return overview
        })
    }

    function formatVideoBytes(bytes) {
        const value = Number(bytes) || 0
        if (value < 1024) return value + ' B'
        if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
        if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + ' MB'
        return (value / 1024 / 1024 / 1024).toFixed(2) + ' GB'
    }

    function formatVideoHistoryTime(timestamp) {
        const value = Number(timestamp)
        if (!Number.isFinite(value) || value <= 0) return '时间未知'
        try {
            return new Date(value).toLocaleString('zh-CN', { hour12: false })
        } catch (error) {
            return '时间未知'
        }
    }

    function getVideoHistoryStatus(job) {
        if (job.status === 'completed' && job.cachedSegments >= job.total) return '已完成'
        if (job.status === 'downloading') return '下载中'
        if (job.status === 'paused') return '已暂停'
        return job.status || '未知状态'
    }

    function openBrowserDownloads() {
        const userAgent = String(navigator.userAgent || '')
        const url = /Edg\//i.test(userAgent) ? 'edge://downloads/' : 'chrome://downloads/'
        try {
            if (typeof GM_openInTab === 'function') {
                const tab = GM_openInTab(url, { active: true, insert: true })
                if (tab) return
            }
        } catch (error) {
            console.warn('[MissAV 下载] 无法打开浏览器下载列表：', error)
        }
        try {
            window.open(url, '_blank', 'noopener')
        } catch (error) {
            console.warn('[MissAV 下载] 浏览器阻止了下载列表页面：', error)
        }
    }

    function renderRecentVideoHistory(overview, fileInfo, controls) {
        const history = controls && controls.history
        if (!history) return
        const jobs = (overview.jobs || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        const limit = controls.historyLimit || VIDEO_HISTORY_PAGE_SIZE
        history.list.textContent = ''
        if (!jobs.length) {
            history.empty.textContent = '暂无下载历史'
            history.empty.style.display = ''
        } else {
            history.empty.style.display = 'none'
            jobs.slice(0, limit).forEach(job => {
                const row = document.createElement('div')
                row.className = 'missav-video-history-row'
                const main = document.createElement('div')
                main.className = 'missav-video-history-main'
                const title = document.createElement('div')
                title.className = 'missav-video-history-title'
                title.textContent = (job.filename || '未命名视频') + (job.id === fileInfo.jobId ? '（当前）' : '')
                const meta = document.createElement('div')
                meta.className = 'missav-video-history-meta'
                meta.textContent = getVideoHistoryStatus(job) + ' · ' +
                    formatVideoBytes(job.bytes) + ' · ' +
                    (job.cachedSegments || 0) + '/' + (job.total || 0) + ' 分片 · ' +
                    formatVideoHistoryTime(job.updatedAt)
                main.appendChild(title)
                main.appendChild(meta)
                const openButton = document.createElement('button')
                openButton.className = 'missav-video-history-open'
                openButton.type = 'button'
                openButton.textContent = '下载列表'
                openButton.title = '打开浏览器下载列表，再选择“在文件夹中显示”'
                openButton.addEventListener('click', openBrowserDownloads)
                row.appendChild(main)
                row.appendChild(openButton)
                history.list.appendChild(row)
            })
        }
        const remaining = Math.max(0, jobs.length - limit)
        history.moreButton.style.display = remaining > 0 ? '' : 'none'
        history.moreButton.textContent = remaining > 0 ? '加载更多（还有 ' + remaining + ' 条）' : '加载更多'
    }

    async function refreshVideoCacheSummary(fileInfo, controls) {
        if (!controls || !controls.cacheHint) return
        try {
            const overview = await getVideoCacheOverview()
            const usageHint = overview.usageRatio >= 0.8 ? ' · 空间占用偏高' : ''
            controls.cacheHint.textContent = '当前任务 ' + fileInfo.segments.length + ' 个分片 · 共 ' +
                overview.jobs.length + ' 个缓存任务 · ' + formatVideoBytes(overview.bytes) + usageHint
            renderRecentVideoHistory(overview, fileInfo, controls)
        } catch (error) {
            controls.cacheHint.textContent = fileInfo.segments.length + ' 个分片 · 支持刷新续传'
        }
    }

    async function clearOtherVideoCache(keepJobId, fileInfo, controls) {
        try {
            const overview = await getVideoCacheOverview()
            const candidates = overview.jobs
                .filter(job => job.id !== keepJobId && !activeVideoDownloads.has(job.id) && job.status !== 'downloading')
                .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0))
            if (!candidates.length) {
                controls.progress.textContent = '没有可清理的其他缓存任务'
                return
            }
            const candidateBytes = candidates.reduce((sum, job) => sum + (job.bytes || 0), 0)
            const confirmed = window.confirm('将清理 ' + candidates.length + ' 个旧缓存任务（约 ' + formatVideoBytes(candidateBytes) + '）。\n当前视频缓存会保留，是否继续？')
            if (!confirmed) return
            for (const job of candidates) await clearVideoJob(job.id)
            notifyVideoCacheChanged('clear-other', keepJobId)
            controls.progress.textContent = '已清理 ' + candidates.length + ' 个旧缓存任务，释放约 ' + formatVideoBytes(candidateBytes)
            await refreshVideoCacheSummary(fileInfo, controls)
        } catch (error) {
            controls.progress.textContent = '清理旧缓存失败：' + (error.message || error)
        }
    }

    function safeVideoFilename(name) {
        return (name || 'missav_video')
            .replace(/[\\/:*?"<>|]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 120) || 'missav_video'
    }

    function updateVideoControls(controls, text, color, disabled) {
        controls.downloadButton.textContent = text
        controls.downloadButton.disabled = Boolean(disabled)
        controls.downloadButton.style.backgroundColor = color
    }

    function formatVideoElapsed(milliseconds) {
        const totalSeconds = Math.max(0, Math.floor(Number(milliseconds || 0) / 1000))
        if (totalSeconds < 60) return totalSeconds + ' 秒'
        const minutes = Math.floor(totalSeconds / 60)
        const seconds = String(totalSeconds % 60).padStart(2, '0')
        return minutes + ' 分 ' + seconds + ' 秒'
    }

    function runVideoStageWithTimeout(task, options) {
        const settings = options || {}
        const runtime = settings.runtime || {}
        const parentSignal = runtime.controller && runtime.controller.signal
        const stageController = new AbortController()
        const stageRuntime = { controller: stageController, clearing: Boolean(runtime.clearing) }
        const startedAt = Date.now()
        const timeoutMs = Math.max(1000, Number(settings.timeoutMs) || 15 * 60 * 1000)
        const heartbeatMs = Math.max(250, Number(settings.heartbeatMs) || 1000)

        return new Promise((resolve, reject) => {
            let settled = false
            let timeoutId = null
            let heartbeatId = null
            let parentAbortHandler = null

            const cleanup = () => {
                if (timeoutId) clearTimeout(timeoutId)
                if (heartbeatId) clearInterval(heartbeatId)
                if (parentSignal && parentAbortHandler) {
                    parentSignal.removeEventListener('abort', parentAbortHandler)
                }
            }
            const settle = (handler, value) => {
                if (settled) return
                settled = true
                cleanup()
                handler(value)
            }
            const label = settings.label || '当前处理阶段'

            parentAbortHandler = () => {
                try { stageController.abort() } catch (_) {}
                settle(reject, new Error('下载已取消'))
            }
            if (parentSignal) {
                if (parentSignal.aborted) {
                    parentAbortHandler()
                    return
                }
                parentSignal.addEventListener('abort', parentAbortHandler, { once: true })
            }

            timeoutId = setTimeout(() => {
                if (settled) return
                if (typeof settings.onTimeout === 'function') {
                    try { settings.onTimeout(stageRuntime) } catch (_) {}
                }
                try { stageController.abort() } catch (_) {}
                settle(reject, new Error(label + '超时，缓存已保留，请点击“重新导出”重试'))
            }, timeoutMs)

            heartbeatId = setInterval(() => {
                if (settled || !settings.controls || !settings.controls.progress) return
                if (typeof settings.heartbeat === 'function') {
                    settings.heartbeat({
                        runtime: stageRuntime,
                        elapsedMs: Date.now() - startedAt,
                        label: label
                    })
                    return
                }
                settings.controls.progress.textContent = label + '（已用时 ' +
                    formatVideoElapsed(Date.now() - startedAt) + '，仍在处理）'
            }, heartbeatMs)

            Promise.resolve()
                .then(() => task(stageRuntime))
                .then(value => settle(resolve, value), error => settle(reject, error))
        })
    }

    function getMuxJs() {
        const candidate = typeof muxjs !== 'undefined'
            ? muxjs
            : (typeof window !== 'undefined' ? window.muxjs : null)
        return candidate && candidate.mp4 && typeof candidate.mp4.Transmuxer === 'function'
            ? candidate
            : null
    }

    // mux.js 输出的是 fragmented MP4（moov/mvex + 多个 moof/mdat）。
    // 115 的转码入口对这类文件兼容性不稳定，因此导出前做一次无损整理。
    const FFMPEG_CORE_BASE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm'
    const FFMPEG_LIBRARY_ESM_BASE_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm'
    const FFMPEG_MODULE_WORKER_SOURCE_URL = FFMPEG_LIBRARY_ESM_BASE_URL + '/worker.js'
    const FFMPEG_MAX_INPUT_BYTES = 1536 * 1024 * 1024
    const ffmpegState = {
        instance: null,
        loadPromise: null,
        objectUrls: [],
        queue: Promise.resolve(),
        active: null
    }

    function resetFfmpegState(instance) {
        const target = instance || ffmpegState.instance
        if (target && typeof target.terminate === 'function') {
            try { target.terminate() } catch (_) {}
        }
        if (!instance || ffmpegState.instance === target) {
            ffmpegState.instance = null
            ffmpegState.loadPromise = null
            for (const objectUrl of ffmpegState.objectUrls.splice(0)) {
                try { URL.revokeObjectURL(objectUrl) } catch (_) {}
            }
        }
    }

    function deleteFfmpegFileSafely(ffmpeg, filename) {
        if (!ffmpeg || typeof ffmpeg.deleteFile !== 'function') return Promise.resolve()
        return Promise.race([
            Promise.resolve().then(() => ffmpeg.deleteFile(filename)).catch(() => {}),
            new Promise(resolve => setTimeout(resolve, 5000))
        ])
    }

    function isVideoRuntimeCancelled(runtime) {
        return Boolean(runtime && (runtime.clearing || (runtime.controller && runtime.controller.signal.aborted)))
    }

    function getFfmpegConstructor() {
        const candidate = typeof FFmpegWASM !== 'undefined'
            ? FFmpegWASM
            : (typeof window !== 'undefined' ? window.FFmpegWASM : null)
        return candidate && typeof candidate.FFmpeg === 'function' ? candidate.FFmpeg : null
    }

    async function fetchFfmpegBlobUrl(url, contentType, runtime) {
        const response = await fetch(url, {
            mode: 'cors',
            cache: 'force-cache',
            signal: runtime && runtime.controller ? runtime.controller.signal : undefined
        })
        if (!response.ok) throw new Error('加载 MP4 整理组件失败：HTTP ' + response.status)
        const data = await response.arrayBuffer()
        const blobUrl = URL.createObjectURL(new Blob([data], { type: contentType }))
        ffmpegState.objectUrls.push(blobUrl)
        return blobUrl
    }

    function rewriteFfmpegModuleWorkerSource(source, baseUrl) {
        const normalizedBaseUrl = String(baseUrl || '').replace(/\/$/, '')
        return String(source || '')
            .replace(/from\s+(["'])\.\/const\.js\1/g, 'from "' + normalizedBaseUrl + '/const.js"')
            .replace(/from\s+(["'])\.\/errors\.js\1/g, 'from "' + normalizedBaseUrl + '/errors.js"')
    }

    async function fetchFfmpegModuleWorkerUrl(runtime) {
        const response = await fetch(FFMPEG_MODULE_WORKER_SOURCE_URL, {
            mode: 'cors',
            cache: 'force-cache',
            signal: runtime && runtime.controller ? runtime.controller.signal : undefined
        })
        if (!response.ok) throw new Error('加载 MP4 Worker 组件失败：HTTP ' + response.status)
        const source = await response.text()
        const rewrittenSource = rewriteFfmpegModuleWorkerSource(source, FFMPEG_LIBRARY_ESM_BASE_URL)
        const blobUrl = URL.createObjectURL(new Blob([rewrittenSource], { type: 'text/javascript' }))
        ffmpegState.objectUrls.push(blobUrl)
        return blobUrl
    }

    async function getFfmpeg(runtime) {
        if (ffmpegState.instance && ffmpegState.instance.loaded) return ffmpegState.instance
        if (ffmpegState.loadPromise) return ffmpegState.loadPromise

        ffmpegState.loadPromise = (async () => {
            const Ffmpeg = getFfmpegConstructor()
            if (!Ffmpeg) throw new Error('MP4 整理组件未加载，请确认脚本的 FFmpeg 依赖已成功加载后重试')
            const ffmpeg = new Ffmpeg()
            ffmpegState.instance = ffmpeg
            ffmpeg.on('progress', event => {
                const active = ffmpegState.active
                if (!active || !active.controls || isVideoRuntimeCancelled(active.runtime)) return
                const progress = Number(event && event.progress)
                if (Number.isFinite(progress) && progress >= 0) {
                    active.lastProgressAt = Date.now()
                    active.controls.progress.textContent = '正在整理为 115 兼容 MP4：' + Math.min(100, Math.round(progress * 100)) + '%'
                }
            })
            const signal = runtime && runtime.controller ? runtime.controller.signal : undefined
            const terminateOnAbort = () => resetFfmpegState(ffmpeg)
            if (signal) {
                if (signal.aborted) terminateOnAbort()
                else signal.addEventListener('abort', terminateOnAbort, { once: true })
            }
            try {
                const coreURL = await fetchFfmpegBlobUrl(FFMPEG_CORE_BASE_URL + '/ffmpeg-core.js', 'text/javascript', runtime)
                const wasmURL = await fetchFfmpegBlobUrl(FFMPEG_CORE_BASE_URL + '/ffmpeg-core.wasm', 'application/wasm', runtime)
                const classWorkerURL = await fetchFfmpegModuleWorkerUrl(runtime)
                await ffmpeg.load({
                    coreURL: coreURL,
                    wasmURL: wasmURL,
                    classWorkerURL: classWorkerURL
                }, { signal: signal })
                return ffmpeg
            } finally {
                if (signal) signal.removeEventListener('abort', terminateOnAbort)
            }
        })()

        try {
            return await ffmpegState.loadPromise
        } catch (error) {
            resetFfmpegState()
            throw error
        }
    }

    function queueFfmpegTask(task) {
        const run = ffmpegState.queue.then(task, task)
        ffmpegState.queue = run.catch(() => {})
        return run
    }

    function hasMp4Box(bytes, name) {
        if (!bytes || bytes.byteLength < 12) return false
        for (let offset = 4; offset + 4 <= bytes.byteLength; offset++) {
            if (bytes[offset] !== name.charCodeAt(0) ||
                bytes[offset + 1] !== name.charCodeAt(1) ||
                bytes[offset + 2] !== name.charCodeAt(2) ||
                bytes[offset + 3] !== name.charCodeAt(3)) continue
            const sizeOffset = offset - 4
            const size = new DataView(bytes.buffer, bytes.byteOffset + sizeOffset, 4).getUint32(0)
            if (size === 0 || (size >= 8 && sizeOffset + size <= bytes.byteLength)) return true
            if (size === 1 && sizeOffset + 16 <= bytes.byteLength) return true
        }
        return false
    }

    async function isFragmentedMp4(blob) {
        const probeSize = Math.min(blob.size, 8 * 1024 * 1024)
        const bytes = new Uint8Array(await blob.slice(0, probeSize).arrayBuffer())
        return hasMp4Box(bytes, 'mvex') || hasMp4Box(bytes, 'moof')
    }

    // 115 转码/秒传入口要求普通 MP4：moov 在文件前部、无 mvex（非分片 MP4）。
    async function is115ReadyMp4(blob) {
        const probeSize = Math.min(blob.size, 8 * 1024 * 1024)
        if (probeSize < 12) return false
        const bytes = new Uint8Array(await blob.slice(0, probeSize).arrayBuffer())
        return hasMp4Box(bytes, 'moov') && !hasMp4Box(bytes, 'mvex')
    }

    async function updateMp4CreationTime(blob, time) {
        const parts = []
        let offset = 0
        let updatedFields = 0
        const mp4EpochOffset = 2082844800
        const mp4Time = Math.floor(time.getTime() / 1000) + mp4EpochOffset

        while (offset + 8 <= blob.size) {
            const header = new Uint8Array(await blob.slice(offset, offset + 16).arrayBuffer())
            if (header.byteLength < 8) break
            const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
            let boxSize = view.getUint32(0)
            let headerSize = 8
            if (boxSize === 1) {
                if (header.byteLength < 16) throw new Error('MP4 扩展 Box 头不完整')
                const largeSize = view.getBigUint64(8)
                if (largeSize > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('MP4 Box 超出浏览器可处理范围')
                boxSize = Number(largeSize)
                headerSize = 16
            } else if (boxSize === 0) {
                boxSize = blob.size - offset
            }
            if (boxSize < headerSize || offset + boxSize > blob.size) throw new Error('MP4 Box 长度无效')
            const type = String.fromCharCode(header[4], header[5], header[6], header[7])
            if (type === 'moov') {
                const moovBytes = new Uint8Array(await blob.slice(offset, offset + boxSize).arrayBuffer())
                const timestampBoxes = new Set(['mvhd', 'tkhd', 'mdhd'])
                const containers = new Set(['moov', 'trak', 'mdia'])
                const walk = (start, end, depth) => {
                    if (depth > 8 || start >= end) return
                    forEachMp4Box(moovBytes, start, end, (childType, contentStart, contentEnd) => {
                        if (timestampBoxes.has(childType)) {
                            if (contentStart + 4 > contentEnd) return
                            const version = moovBytes[contentStart]
                            const fieldOffset = contentStart + 4
                            if (version === 1) {
                                if (fieldOffset + 16 > contentEnd) return
                                const timestamp = BigInt(mp4Time)
                                const boxView = new DataView(moovBytes.buffer, moovBytes.byteOffset)
                                boxView.setBigUint64(fieldOffset, timestamp)
                                boxView.setBigUint64(fieldOffset + 8, timestamp)
                                updatedFields += 2
                            } else if (version === 0) {
                                if (fieldOffset + 8 > contentEnd) return
                                const boxView = new DataView(moovBytes.buffer, moovBytes.byteOffset)
                                boxView.setUint32(fieldOffset, mp4Time)
                                boxView.setUint32(fieldOffset + 4, mp4Time)
                                updatedFields += 2
                            }
                        } else if (containers.has(childType)) {
                            walk(contentStart, contentEnd, depth + 1)
                        }
                    })
                }
                walk(0, moovBytes.byteLength, 0)
                parts.push(moovBytes)
            } else {
                parts.push(blob.slice(offset, offset + boxSize))
            }
            offset += boxSize
        }
        if (offset !== blob.size || updatedFields === 0) {
            throw new Error(updatedFields === 0 ? 'MP4 中没有找到创建时间字段' : 'MP4 顶层 Box 不完整')
        }
        return { blob: new Blob(parts, { type: 'video/mp4' }), updatedFields: updatedFields }
    }

    const VIDEO_CODEC_NAMES = {
        avc1: 'H.264', avc3: 'H.264',
        hvc1: 'H.265', hev1: 'H.265',
        dvh1: '杜比视界', dva1: '杜比视界', dvhe: '杜比视界', dvav: '杜比视界',
        av01: 'AV1', vp09: 'VP9'
    }
    const AUDIO_CODEC_NAMES = {
        mp4a: 'AAC', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3', opus: 'Opus',
        alac: 'ALAC', flac: 'FLAC', dtsc: 'DTS', dtsh: 'DTS-HD', dtsl: 'DTS'
    }

    function forEachMp4Box(bytes, start, end, visitor) {
        let offset = start
        let guard = 0
        while (offset + 8 <= end && guard++ < 4096) {
            const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8)
            let size = view.getUint32(0)
            const type = String.fromCharCode(
                bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]
            )
            let header = 8
            if (size === 1) {
                if (offset + 16 > end) break
                const wide = new DataView(bytes.buffer, bytes.byteOffset + offset + 8, 8)
                if (wide.getUint32(0) !== 0) break
                size = wide.getUint32(4)
                header = 16
            } else if (size === 0) {
                size = end - offset
            }
            if (!Number.isFinite(size) || size < header || offset + size > end) break
            visitor(type, offset + header, offset + size)
            offset += size
        }
    }

    function findAvcProfile(bytes, start, end) {
        // avcC: box type 之后依次是 configurationVersion、AVCProfileIndication。
        for (let i = start; i + 6 <= end; i++) {
            if (bytes[i] === 0x61 && bytes[i + 1] === 0x76 &&
                bytes[i + 2] === 0x63 && bytes[i + 3] === 0x43) return bytes[i + 5]
        }
        return 0
    }

    // 导出文件里真正写了什么编码，以 stsd 的 sample entry 为准，不靠播放列表声明。
    async function inspectMp4Codecs(blob) {
        const probeSize = Math.min(blob.size, 16 * 1024 * 1024)
        if (probeSize < 12) return { entries: [], friendly: null, label: '编码未识别', issues: [] }
        const bytes = new Uint8Array(await blob.slice(0, probeSize).arrayBuffer())
        const entries = []
        let avcProfile = 0
        const containers = { moov: 1, trak: 1, mdia: 1, minf: 1, stbl: 1 }
        const walk = (start, end, depth) => {
            if (depth > 6 || start >= end) return
            forEachMp4Box(bytes, start, end, (type, contentStart, contentEnd) => {
                if (type === 'stsd') {
                    forEachMp4Box(bytes, contentStart + 8, contentEnd, entryType => {
                        entries.push(entryType)
                        if (/^(avc1|avc3)$/.test(entryType) && !avcProfile) {
                            avcProfile = findAvcProfile(bytes, contentStart, contentEnd)
                        }
                    })
                } else if (containers[type]) {
                    walk(contentStart, contentEnd, depth + 1)
                }
            })
        }
        walk(0, bytes.byteLength, 0)
        if (!entries.length) return { entries: [], friendly: null, label: '编码未识别', issues: [] }
        const videoEntries = entries.filter(type => VIDEO_CODEC_NAMES[type])
        const audioEntries = entries.filter(type => AUDIO_CODEC_NAMES[type])
        const issues = []
        videoEntries.forEach(type => {
            if (VIDEO_CODEC_NAMES[type] !== 'H.264') issues.push('视频 ' + type + '（' + VIDEO_CODEC_NAMES[type] + '）非 H.264')
        })
        audioEntries.forEach(type => {
            if (AUDIO_CODEC_NAMES[type] !== 'AAC') issues.push('音频 ' + type + '（' + AUDIO_CODEC_NAMES[type] + '）非 AAC')
        })
        if (avcProfile >= 110) issues.push('H.264 profile ' + avcProfile + '（10bit/4:2:2 等），115 在线预览常需转码')
        const friendly = issues.length === 0
        const videoLabel = videoEntries.length ? VIDEO_CODEC_NAMES[videoEntries[0]] : '未知视频'
        const audioLabel = audioEntries.length ? AUDIO_CODEC_NAMES[audioEntries[0]] : '无音轨'
        return {
            entries: entries,
            friendly: friendly,
            label: videoLabel + ' + ' + audioLabel + (friendly ? '（115 可直放）' : '（115 需转码）'),
            issues: issues
        }
    }

    async function convertMp4For115(inputBlob, controls, runtime, reencode) {
        if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')

        if (inputBlob.size > FFMPEG_MAX_INPUT_BYTES) {
            const sizeMb = Math.round(inputBlob.size / 1024 / 1024)
            console.warn('[MissAV 下载] 文件 ' + sizeMb + ' MB 超过浏览器内存整理上限，导出原始 MP4')
            controls.progress.textContent = '文件 ' + sizeMb + ' MB 超过浏览器内存整理上限，保留原始 MP4'
            return { blob: inputBlob, compatible: false, tooLarge: true }
        }

        const timeoutMs = Math.min(
            15 * 60 * 1000,
            Math.max(3 * 60 * 1000, 3 * 60 * 1000 + Math.ceil(inputBlob.size / (8 * 1024 * 1024)) * 1000)
        )
        return queueFfmpegTask(async () => {
            const inputName = 'missav-convert-input.mp4'
            const outputName = 'missav-115-compatible-output.mp4'
            const active = { controls: controls, runtime: runtime, lastProgressAt: 0 }
            let ffmpeg = null
            let stageAbortHandler = null
            let stageSignal = null
            ffmpegState.active = active
            try {
                return await runVideoStageWithTimeout(async stageRuntime => {
                    stageAbortHandler = () => resetFfmpegState(ffmpeg || ffmpegState.instance)
                    stageSignal = stageRuntime.controller.signal
                    stageSignal.addEventListener('abort', stageAbortHandler, { once: true })
                    const ffmpegRuntime = {
                        controller: stageRuntime.controller,
                        clearing: Boolean(runtime && runtime.clearing)
                    }
                    controls.progress.textContent = '正在加载 MP4 整理组件…首次使用会加载约 31 MB 组件'
                    ffmpeg = await getFfmpeg(ffmpegRuntime)
                    if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
                    controls.progress.textContent = '正在整理为 115 兼容 MP4：准备输入数据'
                    await deleteFfmpegFileSafely(ffmpeg, inputName)
                    await deleteFfmpegFileSafely(ffmpeg, outputName)
                    const inputBytes = new Uint8Array(await inputBlob.arrayBuffer())
                    if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
                    controls.progress.textContent = '正在整理为 115 兼容 MP4：写入输入数据'
                    await ffmpeg.writeFile(inputName, inputBytes)
                    const command = reencode ? [
                        '-i', inputName,
                        '-map', '0:v:0',
                        '-map', '0:a?',
                        '-sn', '-dn',
                        '-c:v', 'libx264',
                        '-preset', 'veryfast',
                        '-crf', '22',
                        '-pix_fmt', 'yuv420p',
                        '-profile:v', 'high',
                        '-level', '4.1',
                        '-c:a', 'aac',
                        '-b:a', '128k',
                        '-ac', '2',
                        '-movflags', '+faststart',
                        outputName
                    ] : [
                        '-i', inputName,
                        '-map', '0:v:0',
                        '-map', '0:a?',
                        '-c', 'copy',
                        '-avoid_negative_ts', 'make_zero',
                        '-movflags', '+faststart',
                        outputName
                    ]
                    controls.progress.textContent = reencode
                        ? '正在自动转换为 115 兼容格式（H.264/AAC）'
                        : '正在无损整理为普通 MP4'
                    const exitCode = await ffmpeg.exec(command, -1, { signal: stageRuntime.controller.signal })
                    if (exitCode !== 0) throw new Error('FFmpeg 退出码 ' + exitCode)
                    if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
                    controls.progress.textContent = '正在整理为 115 兼容 MP4：读取输出文件'
                    const outputBytes = await ffmpeg.readFile(outputName)
                    if (!outputBytes || !outputBytes.byteLength) throw new Error('MP4 整理失败：没有生成输出文件')
                    const view = outputBytes instanceof Uint8Array
                        ? outputBytes
                        : new Uint8Array(outputBytes)
                    return { blob: new Blob([view], { type: 'video/mp4' }), compatible: true, tooLarge: false, reencoded: reencode }
                }, {
                    runtime: runtime,
                    controls: controls,
                    label: reencode ? '115 兼容转码' : 'MP4 无损整理',
                    timeoutMs: timeoutMs,
                    heartbeat: heartbeat => {
                        const state = ffmpegState.active
                        if (state && state.lastProgressAt && Date.now() - state.lastProgressAt < 3000) return
                        controls.progress.textContent = 'MP4 整理中（已用时 ' +
                            formatVideoElapsed(heartbeat.elapsedMs) + '，浏览器仍在处理）'
                    },
                    onTimeout: () => {
                        resetFfmpegState(ffmpeg || ffmpegState.instance)
                        if (ffmpegState.active === active) ffmpegState.active = null
                    }
                })
            } catch (error) {
                if (isVideoRuntimeCancelled(runtime) || (error && error.name === 'AbortError')) {
                    throw new Error('下载已取消')
                }
                throw new Error('MP4 整理失败：' + (error && error.message ? error.message : error))
            } finally {
                if (stageSignal && stageAbortHandler) {
                    stageSignal.removeEventListener('abort', stageAbortHandler)
                }
                if (ffmpegState.active === active) ffmpegState.active = null
                await deleteFfmpegFileSafely(ffmpeg, inputName)
                await deleteFfmpegFileSafely(ffmpeg, outputName)
            }
        })
    }

    async function transmuxTsToMp4(blobs, controls, runtime) {
        const mux = getMuxJs()
        if (!mux) {
            throw new Error('TS 转 MP4 组件未加载，请确认脚本的 mux.js 依赖已成功加载后重试')
        }

        const outputChunks = []
        let initSegmentAdded = false
        let transmuxError = null
        const transmuxer = new mux.mp4.Transmuxer({
            remux: true,
            keepOriginalTimestamps: false
        })

        transmuxer.on('data', segment => {
            if (!initSegmentAdded && segment.initSegment && segment.initSegment.byteLength) {
                outputChunks.push(new Uint8Array(segment.initSegment))
                initSegmentAdded = true
            }
            if (segment.data && segment.data.byteLength) {
                outputChunks.push(new Uint8Array(segment.data))
            }
        })
        transmuxer.on('error', error => {
            transmuxError = error instanceof Error ? error : new Error(String(error || '未知转封装错误'))
        })

        for (let i = 0; i < blobs.length; i++) {
            if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
            controls.progress.textContent = '正在转换 MP4 ' + (i + 1) + '/' + blobs.length + ' 个分片'
            const bytes = new Uint8Array(await blobs[i].arrayBuffer())
            if (bytes.byteLength) {
                transmuxer.push(bytes)
                // 按 HLS 分片输出独立的 moof/mdat，保留关键帧边界，避免快进时从错误帧开始解码。
                transmuxer.flush()
            }
            if (transmuxError) throw new Error('TS 转 MP4 失败：' + transmuxError.message)
        }
        if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
        if (transmuxError) throw new Error('TS 转 MP4 失败：' + transmuxError.message)
        if (!outputChunks.length || !initSegmentAdded) {
            throw new Error('TS 转 MP4 失败：没有生成有效的 MP4 数据')
        }
        return new Blob(outputChunks, { type: 'video/mp4' })
    }

    async function exportCachedVideo(job, controls, runtime, skippedIndexes) {
        updateVideoControls(controls, '正在合并...', 'lightyellow', true)
        controls.progress.textContent = '正在从缓存生成文件'
        const blobs = []
        const skipped = skippedIndexes || new Set()
        for (let i = 0; i < job.segments.length; i++) {
            if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
            if (skipped.has(i)) continue
            if (i === 0 || (i + 1) % 10 === 0 || i + 1 === job.segments.length) {
                controls.progress.textContent = '正在读取缓存 ' + (i + 1) + '/' + job.segments.length + ' 个分片'
            }
            const blob = await getVideoSegment(job.id, i)
            if (!blob) throw new Error('缓存中缺少第 ' + (i + 1) + ' 个分片')
            blobs.push(blob)
        }
        if (!blobs.length) throw new Error('没有可拼合的已缓存分片')
        if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
        controls.progress.textContent = '正在拼接 ' + blobs.length + ' 个分片'
        const assembledBlob = job.container === 'ts'
            ? await transmuxTsToMp4(blobs, controls, runtime)
            : new Blob(blobs, { type: 'video/mp4' })
        blobs.length = 0
        if (isVideoRuntimeCancelled(runtime)) throw new Error('下载已取消')
        const fragmented = await isFragmentedMp4(assembledBlob)
        let conversionResult = { blob: assembledBlob, compatible: !fragmented, tooLarge: false, reencoded: false }
        let warning = ''
        if (fragmented) {
            try {
                conversionResult = await convertMp4For115(assembledBlob, controls, runtime, false)
            } catch (error) {
                if (isVideoRuntimeCancelled(runtime)) throw error
                console.error('[MissAV 下载] MP4 整理失败，降级导出原始文件：', error)
                warning = 'MP4 无损整理失败（' + (error.message || error) + '）；已保留原始 MP4'
                conversionResult = { blob: assembledBlob, compatible: false, tooLarge: false, reencoded: false }
            }
        }
        let codecInfo = { friendly: null, label: '编码未识别', issues: [] }
        controls.progress.title = ''
        try {
            codecInfo = await inspectMp4Codecs(conversionResult.blob)
        } catch (error) {
            console.warn('[MissAV 下载] 编码检测失败：', error)
        }
        let ready = await is115ReadyMp4(conversionResult.blob)
        if ((codecInfo.friendly !== true || !ready) && !conversionResult.tooLarge) {
            try {
                const transcoded = await convertMp4For115(conversionResult.blob, controls, runtime, true)
                if (transcoded.tooLarge) {
                    conversionResult.tooLarge = true
                    warning = '文件超过浏览器内自动转码上限，已保留整理后的原文件'
                } else {
                    conversionResult = transcoded
                    codecInfo = await inspectMp4Codecs(conversionResult.blob)
                    ready = await is115ReadyMp4(conversionResult.blob)
                    fileInfo.codecInfo = codecInfo
                    if (codecInfo.friendly !== true || !ready) {
                        warning = '自动转码已完成，但编码检查仍未确认 115 兼容性'
                    } else {
                        warning = ''
                    }
                }
            } catch (error) {
                if (isVideoRuntimeCancelled(runtime)) throw error
                warning = '自动转换为 H.264/AAC 失败（' + (error.message || error) + '）；已保留原始文件'
                console.error('[MissAV 下载] 自动 H.264/AAC 转码失败：', error)
            }
        }
        let outputBlob = conversionResult.blob
        let creationTimeHint = ''
        try {
            const timestampResult = await updateMp4CreationTime(outputBlob, new Date())
            outputBlob = timestampResult.blob
        } catch (error) {
            creationTimeHint = ' · MP4 内部时间写入失败'
            console.warn('[MissAV 下载] 未能更新 MP4 创建时间：', error)
        }
        ready = await is115ReadyMp4(outputBlob)
        if (!ready && !warning) warning = '导出文件未通过普通 MP4 结构检查，115 可能无法播放'
        const codecHint = ' · ' + codecInfo.label + (conversionResult.reencoded ? ' · 已自动转为 H.264/AAC' : '') + creationTimeHint
        const blobUrl = URL.createObjectURL(outputBlob)
        const link = document.createElement('a')
        link.href = blobUrl
        const filename = safeVideoFilename(job.filename).replace(/\.(?:mp4|ts)$/i, '')
        link.download = filename + '.mp4'
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
        updateVideoControls(controls, '重新导出', 'lightgreen', false)
        if (skipped.size) {
            const skippedLabels = Array.from(skipped)
                .map(index => getVideoMediaSegmentNumber(job.segments, index))
                .filter(Number.isFinite)
                .sort((a, b) => a - b)
            controls.progress.textContent = '已强行拼合，跳过媒体分片 ' + formatVideoNumberRanges(skippedLabels) +
                '；播放会跳过对应片段' + (warning ? '；' + warning : '') + codecHint + '；缓存仍保留'
        } else if (warning) {
            controls.progress.textContent = warning + codecHint + '；缓存仍保留'
        } else if (conversionResult.tooLarge) {
            controls.progress.textContent = '已完成；文件过大，浏览器内无法自动整理，保留原文件；115 可能无法播放' + codecHint + '；缓存仍保留'
        } else if (ready) {
            controls.progress.textContent = '已完成（115 兼容 MP4，moov 前置）' + codecHint + '；缓存仍保留；不需要时点击“清除缓存”'
        } else {
            controls.progress.textContent = '已完成（MP4，未确认 115 兼容性）' + codecHint + '；缓存仍保留；不需要时点击“清除缓存”'
        }
    }

    function getVideoMediaSegmentNumber(segments, targetIndex) {
        let mediaNumber = 0
        for (let index = 0; index < segments.length; index++) {
            if (segments[index].isInit) continue
            mediaNumber += 1
            if (index === targetIndex) return mediaNumber
        }
        return null
    }

    function formatVideoNumberRanges(numbers) {
        const sorted = Array.from(new Set(numbers)).sort((a, b) => a - b)
        const ranges = []
        for (let index = 0; index < sorted.length; index++) {
            const start = sorted[index]
            let end = start
            while (index + 1 < sorted.length && sorted[index + 1] === end + 1) {
                end = sorted[++index]
            }
            ranges.push(start === end ? String(start) : start + '-' + end)
        }
        return ranges.join(', ')
    }

    function updateVideoSkipPanel(controls, segments, missingIndexes) {
        const indexes = Array.isArray(missingIndexes) ? missingIndexes : []
        const mediaNumbers = indexes
            .filter(index => segments[index] && !segments[index].isInit)
            .map(index => getVideoMediaSegmentNumber(segments, index))
            .filter(Number.isFinite)
            .sort((a, b) => a - b)
        const hasInitMissing = indexes.some(index => segments[index] && segments[index].isInit)
        if (!mediaNumbers.length && !hasInitMissing) {
            controls.skipSegmentsStatus.textContent = '下载尚未检测到可跳过的缺失片段。'
            controls.skipSegmentsButton.disabled = true
            return
        }
        controls.skipSegmentsStatus.textContent = hasInitMissing
            ? '检测到初始化片段缺失，无法通过跳过该片段拼合。'
            : '已检测到缺失媒体分片 ' + formatVideoNumberRanges(mediaNumbers) + '。'
        controls.skipSegmentsButton.disabled = hasInitMissing
    }

    async function forceAssembleSelectedVideoSegments(fileInfo, controls) {
        if (activeVideoDownloads.has(fileInfo.jobId)) {
            controls.progress.textContent = '请先暂停当前下载，再执行强行拼合'
            return
        }
        let job = await getVideoJob(fileInfo.jobId)
        if (!job) {
            controls.progress.textContent = '当前没有可用的下载缓存'
            return
        }
        job = { ...job, segments: fileInfo.segments, total: fileInfo.segments.length }
        const cachedIndexes = new Set(await getVideoSegmentIndexes(job.id))
        const skippedIndexes = new Set((Array.isArray(job.missingSegments) ? job.missingSegments : [])
            .filter(index => !cachedIndexes.has(index)))
        if (!skippedIndexes.size) {
            controls.progress.textContent = '下载流程尚未检测到缺失分片，暂时不能强行拼合'
            return
        }
        if (Array.from(skippedIndexes).some(index => !job.segments[index] || job.segments[index].isInit)) {
            controls.progress.textContent = '缺少播放列表初始化片段，无法仅跳过该片段进行拼合'
            return
        }
        const missing = job.segments
            .map((segment, index) => index)
            .filter(index => !skippedIndexes.has(index) && !cachedIndexes.has(index))
        if (missing.length) {
            const missingMediaNumbers = missing
                .filter(index => !job.segments[index].isInit)
                .map(index => getVideoMediaSegmentNumber(job.segments, index))
                .filter(Number.isFinite)
            const missingLabels = [
                missing.some(index => job.segments[index].isInit) ? '初始化片段' : '',
                missingMediaNumbers.length ? '媒体分片 ' + formatVideoNumberRanges(missingMediaNumbers) : ''
            ].filter(Boolean).join('、')
            controls.progress.textContent = '除已检测到的缺失分片外，还缺少 ' + missingLabels +
                '。请继续下载后再强行拼合'
            return
        }
        const hasRemainingMedia = job.segments.some((segment, index) =>
            !segment.isInit && !skippedIndexes.has(index) && cachedIndexes.has(index))
        if (!hasRemainingMedia) {
            controls.progress.textContent = '没有剩余的已缓存媒体片段可拼合'
            return
        }
        const skippedNumbers = Array.from(skippedIndexes)
            .filter(index => !cachedIndexes.has(index))
            .map(index => getVideoMediaSegmentNumber(job.segments, index))
            .filter(Number.isFinite)
            .sort((a, b) => a - b)
        const confirmed = window.confirm(
            '下载检测到媒体分片 ' + formatVideoNumberRanges(skippedNumbers) + ' 缺失。\n' +
            '确认放弃这些分片并仅拼合其余已缓存片段吗？对应画面和声音会缺失，本次操作不会重新请求。'
        )
        if (!confirmed) return
        const runtime = { controller: new AbortController(), clearing: false }
        controls.skipSegmentsButton.disabled = true
        controls.downloadButton.disabled = true
        try {
            await exportCachedVideo(job, controls, runtime, skippedIndexes)
        } catch (error) {
            controls.progress.textContent = '强行拼合失败：' + (error.message || error) + '；缓存仍保留'
            updateVideoControls(controls, job.status === 'completed' ? '重新导出' : '继续下载', 'lightyellow', false)
        } finally {
            updateVideoSkipPanel(controls, job.segments, job.missingSegments)
            if (job.status === 'completed') {
                controls.downloadButton.disabled = false
            } else {
                updateVideoControls(controls, '继续下载', 'lightyellow', false)
            }
        }
    }

    async function startOrResumeVideoDownload(fileInfo, controls, requestDirectoryPermission) {
        const jobId = fileInfo.jobId
        if (activeVideoDownloads.has(jobId)) return
        const runtime = { controller: new AbortController(), clearing: false, manualPause: false, resolveDone: null }
        runtime.refreshPlaylist = createVideoPlaylistRefresher(fileInfo, runtime)
        runtime.done = new Promise(resolve => { runtime.resolveDone = resolve })
        activeVideoDownloads.set(jobId, runtime)
        try {
            let job = await getVideoJob(jobId)
            if (!job) {
                job = {
                    id: jobId,
                    playlistUrl: fileInfo.url,
                    filename: fileInfo.filename,
                    segments: fileInfo.segments,
                    total: fileInfo.segments.length,
                    completed: 0,
                    container: fileInfo.container,
                    segmentSignature: fileInfo.segmentSignature,
                    status: 'paused',
                    updatedAt: Date.now()
                }
            } else {
                job.playlistUrl = fileInfo.url
                job.filename = fileInfo.filename
                job.segments = fileInfo.segments
                job.total = fileInfo.segments.length
                job.container = fileInfo.container
                job.segmentSignature = fileInfo.segmentSignature
            }

            const cacheDirectory = await prepareVideoCacheJob(job, controls, requestDirectoryPermission !== false, runtime)
            if (!cacheDirectory) throw new Error('请先设置视频缓存目录，再继续下载')
            await saveVideoJob(job)
            const cachedIndexes = new Set(await getVideoSegmentIndexes(jobId))
            runtime.connectionMonitor = {
                active: new Map(),
                completed: cachedIndexes.size,
                total: job.total,
                retries: 0,
                failures: [],
                lastError: '',
                phase: '准备下载'
            }
            updateVideoConnectionMonitor(controls, runtime)
            if (job.status === 'completed' && cachedIndexes.size === job.total) {
                runtime.connectionMonitor.phase = '已完成'
                updateVideoConnectionMonitor(controls, runtime)
                await exportCachedVideo(job, controls, runtime)
                return
            }

            runtime.connectionMonitor.phase = '下载中'
            job.missingSegments = []
            updateVideoSkipPanel(controls, job.segments, [])
            job.status = 'downloading'
            job.completed = cachedIndexes.size
            job.updatedAt = Date.now()
            await saveVideoJob(job)
            notifyVideoCacheChanged('downloading', jobId)
            await refreshVideoCacheSummary(fileInfo, controls)
            updateVideoControls(controls, '暂停下载', 'lightgreen', false)
            controls.progress.textContent = 'v' + VIDEO_SCRIPT_VERSION + ' · 已缓存 ' + job.completed + '/' + job.total + ' 个分片'

            // 分片并发下载；每个分片写入用户目录后再保存索引，确保刷新后可以续传。
            let nextIndex = 0
            let workerError = null
            const failedIndexes = new Set()
            const downloadWorker = async workerId => {
                try {
                    while (true) {
                        if (runtime.clearing) throw new Error('下载已取消')
                        const i = nextIndex++
                        if (i >= job.segments.length) return
                        if (cachedIndexes.has(i)) continue

                        const segment = job.segments[i]
                        let blob = null
                        try {
                            blob = await fetchVideoSegmentWithRetry(segment, runtime, controls, workerId)
                        } catch (error) {
                            // 单个分片失败不再中断整轮下载：记录后继续，结尾统一提示补下。
                            if (runtime.clearing || runtime.controller.signal.aborted || workerError) throw error
                            if (isVideoAccessDenied(error)) {
                                runtime.accessDeniedError = isVideoAccessDenied(error) ? error : null
                                workerError = error
                                runtime.controller.abort()
                                throw error
                            }
                            failedIndexes.add(i)
                            if (isVideoVariantUnavailable(error)) {
                                runtime.variantUnavailableError = error
                                if (!segment.alternateUrls || !segment.alternateUrls.length) {
                                    workerError = error
                                    runtime.controller.abort()
                                    throw error
                                }
                            }
                            if (runtime.connectionMonitor) {
                                runtime.connectionMonitor.failures.push({
                                    index: i,
                                    message: error.message || String(error)
                                })
                            }
                            console.warn('[MissAV 下载] 分片 ' + (i + 1) + ' 暂未下载：', error)
                            continue
                        }
                        await saveVideoSegment(job, i, blob)
                        cachedIndexes.add(i)
                        job.completed = cachedIndexes.size
                        job.updatedAt = Date.now()
                        updateVideoControls(controls, '暂停下载', 'lightgreen', false)
                        controls.progress.textContent = '已缓存 ' + job.completed + '/' + job.total + ' 个分片（' + VIDEO_DOWNLOAD_CONCURRENCY + ' 路并发）'
                    }
                } catch (error) {
                    if (!runtime.clearing && !workerError) {
                        workerError = error
                        runtime.controller.abort()
                    }
                    throw error
                }
            }
            const workerCount = Math.min(
                VIDEO_DOWNLOAD_CONCURRENCY,
                Math.max(1, job.segments.length - cachedIndexes.size)
            )
            try {
                await Promise.all(Array.from({ length: workerCount }, (_, index) => downloadWorker(index + 1)))
            } catch (error) {
                throw workerError || error
            }
            if (failedIndexes.size) {
                runtime.connectionMonitor.phase = '尝试读取浏览器缓存'
                updateVideoConnectionMonitor(controls, runtime)
                const pendingIndexes = Array.from(failedIndexes).sort((a, b) => a - b)
                for (const index of pendingIndexes) {
                    if (runtime.clearing || runtime.controller.signal.aborted) throw new Error('下载已取消')
                    controls.progress.textContent = '尝试从浏览器缓存补取第 ' + (index + 1) + ' 个分片'
                    try {
                        const blob = await fetchVideoSegmentFromBrowserCache(job.segments[index], runtime.controller.signal)
                        await saveVideoSegment(job, index, blob)
                        cachedIndexes.add(index)
                        failedIndexes.delete(index)
                        job.completed = cachedIndexes.size
                        job.updatedAt = Date.now()
                        await saveVideoJob(job)
                        runtime.connectionMonitor.failures = runtime.connectionMonitor.failures
                            .filter(failure => failure.index !== index)
                    } catch (cacheError) {
                        if (isVideoAccessDenied(cacheError)) {
                            runtime.accessDeniedError = cacheError
                            runtime.controller.abort()
                            throw cacheError
                        }
                    }
                }
            }
            if (failedIndexes.size) {
                const missing = Array.from(failedIndexes).sort((a, b) => a - b)
                job.missingSegments = missing
                job.status = 'paused'
                job.updatedAt = Date.now()
                await saveVideoJob(job)
                updateVideoSkipPanel(controls, job.segments, missing)
                const shown = missing.slice(0, 24).map(index => index + 1).join(', ')
                const summary = missing.length > 24 ? shown + ' …（共 ' + missing.length + ' 个）' : shown
                runtime.connectionMonitor.phase = '仍有分片缺失'
                runtime.connectionMonitor.lastError = '缺失分片：' + summary
                updateVideoConnectionMonitor(controls, runtime)
                if (runtime.variantUnavailableError) runtime.variantUnavailableError.missingIndexes = missing
                throw new Error('仍有 ' + missing.length + ' 个分片无法取得；已尝试读取浏览器缓存。缺失分片：' + summary + '。缓存已保留，未合并不完整视频')
            }

            job.status = 'completed'
            job.missingSegments = []
            job.completed = job.total
            job.updatedAt = Date.now()
            await saveVideoJob(job)
            runtime.connectionMonitor.phase = '已完成'
            updateVideoConnectionMonitor(controls, runtime)
            notifyVideoCacheChanged('completed', jobId)
            await refreshVideoCacheSummary(fileInfo, controls)
            await exportCachedVideo(job, controls, runtime)
        } catch (error) {
            if (!runtime.clearing) {
                if (runtime.connectionMonitor) {
                    runtime.connectionMonitor.phase = runtime.manualPause ? '已暂停' : '已停止'
                    updateVideoConnectionMonitor(controls, runtime)
                }
                const job = await getVideoJob(jobId).catch(() => null)
                if (runtime.variantUnavailableError && Array.isArray(fileInfo.variantFallbacks) && fileInfo.variantFallbacks.length) {
                    if (job && job.status !== 'completed') {
                        job.status = 'paused'
                        job.updatedAt = Date.now()
                        await saveVideoJob(job).catch(() => {})
                    }
                    let fallbackInfo = null
                    let fallbackError = null
                    let fallbackIndex = -1
                    for (let i = 0; i < fileInfo.variantFallbacks.length; i++) {
                        try {
                            fallbackInfo = await loadVideoVariantInfo(fileInfo, fileInfo.variantFallbacks[i])
                            fallbackIndex = i
                            break
                        } catch (loadError) {
                            fallbackError = loadError
                            if (isVideoAccessDenied(loadError)) break
                        }
                    }
                    if (fallbackInfo) {
                        fallbackInfo.probedVariantInfos = fileInfo.probedVariantInfos || []
                        attachVideoSegmentAlternateSizes(
                            fallbackInfo.segments,
                            fallbackInfo.probedVariantInfos.filter(info => info.url !== fallbackInfo.url)
                        )
                        fallbackInfo.variantFallbacks = fileInfo.variantFallbacks.slice(fallbackIndex + 1)
                        Object.assign(fileInfo, fallbackInfo)
                        controls.qualityBadge.textContent = fileInfo.display
                        controls.qualityText.textContent = fileInfo.codecInfo && fileInfo.codecInfo.friendly !== null
                            ? fileInfo.codecInfo.label
                            : '自适应清晰度 · 编码待导出检测'
                        controls.progress.textContent = '当前清晰度分片返回 HTTP ' + (runtime.variantUnavailableError.status || '') +
                            '，改用 ' + fileInfo.display + ' 完整播放列表继续下载；原清晰度缓存保留'
                        activeVideoDownloads.delete(jobId)
                        notifyVideoCacheChanged('variant-fallback', jobId)
                        await startOrResumeVideoDownload(fileInfo, controls, false)
                        return
                    }
                    if (fallbackError) error = fallbackError
                }
                if (runtime.manualPause) {
                    if (job && job.status !== 'completed') {
                        job.status = 'paused'
                        job.updatedAt = Date.now()
                        await saveVideoJob(job).catch(() => {})
                    }
                    updateVideoControls(controls, '继续下载', 'lightyellow', false)
                    controls.progress.textContent = '已手动暂停，缓存已保留；点击“继续下载”恢复'
                } else if (runtime.accessDeniedError && runtime.accessDeniedError.bucketPunished) {
                    if (job && job.status !== 'completed') {
                        job.status = 'paused'
                        job.updatedAt = Date.now()
                        await saveVideoJob(job).catch(() => {})
                    }
                    updateVideoControls(controls, job && job.status === 'completed' ? '重新导出' : '继续下载', 'lightyellow', false)
                    controls.progress.textContent = '视频源返回 BucketPunish（服务端限制），已停止其他分片请求；已下载缓存保留。请稍后再继续下载'
                } else if (runtime.accessDeniedError) {
                    if (job && job.status !== 'completed') {
                        job.status = 'paused'
                        job.updatedAt = Date.now()
                        await saveVideoJob(job).catch(() => {})
                    }
                    updateVideoControls(controls, '继续下载', 'lightyellow', false)
                    controls.progress.textContent = runtime.accessDeniedError.challenge
                        ? '视频源返回 Cloudflare 验证页，已暂停并保留缓存；请先在视频源完成验证后再继续'
                        : '视频源拒绝了分片请求（HTTP ' + (runtime.accessDeniedError.status || '未知') + '），已暂停并保留缓存'
                } else if (job && job.status !== 'completed') {
                    job.status = 'paused'
                    job.updatedAt = Date.now()
                    await saveVideoJob(job).catch(() => {})
                    updateVideoControls(controls, '继续下载', 'lightyellow', false)
                    controls.progress.textContent = '已暂停，刷新页面后可继续；' + (error.message || error)
                } else if (job && job.status === 'completed') {
                    updateVideoControls(controls, '重新导出', 'lightyellow', false)
                    controls.progress.textContent = '缓存已完整，但导出失败：' + (error.message || error) + '；缓存仍保留，可重试'
                } else {
                    updateVideoControls(controls, '继续下载', 'lightyellow', false)
                    controls.progress.textContent = '已暂停，刷新页面后可继续；' + (error.message || error)
                }
                notifyVideoCacheChanged(runtime.manualPause ? 'paused' : 'error', jobId)
                await refreshVideoCacheSummary(fileInfo, controls)
                console.error('[MissAV 下载]', error)
            }
        } finally {
            if (activeVideoDownloads.get(jobId) === runtime) {
                activeVideoDownloads.delete(jobId)
            }
            if (runtime.resolveDone) runtime.resolveDone()
        }
    }

    async function pauseVideoDownload(fileInfo) {
        const runtime = activeVideoDownloads.get(fileInfo.jobId)
        if (!runtime) return
        runtime.manualPause = true
        runtime.controller.abort()
        await runtime.done.catch(() => {})
    }

    async function restoreVideoDownload(fileInfo, controls) {
        try {
            const job = await getVideoJob(fileInfo.jobId)
            if (!job) return
            updateVideoSkipPanel(controls, fileInfo.segments, job.missingSegments)
            const cachedCount = (await getVideoSegmentIndexes(fileInfo.jobId)).length
            if (job.status === 'completed' && cachedCount === fileInfo.segments.length) {
                updateVideoControls(controls, '重新导出', 'lightgreen', false)
                controls.progress.textContent = '已有完整缓存，点击“重新导出”即可生成文件'
                return
            }
            const cacheDirectory = await resolveVideoCacheDirectory(job, false)
            if (!cacheDirectory) {
                updateVideoControls(controls, '恢复下载', 'lightyellow', false)
                controls.progress.textContent = '检测到已有缓存，请先设置缓存目录后点击“恢复下载”'
                return
            }
            updateVideoControls(controls, '恢复下载', 'lightyellow', false)
            controls.progress.textContent = '检测到上次下载：已缓存 ' + cachedCount + '/' + fileInfo.segments.length + ' 个分片，正在继续'
            startOrResumeVideoDownload(fileInfo, controls, false)
        } catch (error) {
            console.warn('[MissAV 下载] 读取下载缓存失败：', error)
        }
    }

    async function clearVideoDownload(fileInfo, controls) {
        const runtime = activeVideoDownloads.get(fileInfo.jobId)
        if (runtime) {
            runtime.clearing = true
            runtime.controller.abort()
            activeVideoDownloads.delete(fileInfo.jobId)
            await runtime.done.catch(() => {})
        }
        try {
            await clearVideoJob(fileInfo.jobId)
            notifyVideoCacheChanged('clear-current', fileInfo.jobId)
            updateVideoControls(controls, '下载', 'lightgray', false)
            controls.progress.textContent = '对应视频缓存已清除'
            await refreshVideoCacheSummary(fileInfo, controls)
        } catch (error) {
            controls.progress.textContent = '清除缓存失败：' + (error.message || error)
        }
    }

    async function refreshVideoCacheDirectoryLabel(controls) {
        if (!controls || !controls.cacheDirectoryHint) return
        try {
            const handle = await getVideoCacheDirectoryHandle()
            controls.cacheDirectoryHint.textContent = handle
                ? '缓存目录：' + (handle.name || '已选择目录')
                : '缓存目录：未设置（首次下载时选择）'
        } catch (error) {
            controls.cacheDirectoryHint.textContent = '缓存目录：尚未读取'
        }
    }

    function ensureVideoDownloadStyles() {
        if (document.getElementById('missav-video-download-styles')) return
        const style = document.createElement('style')
        style.id = 'missav-video-download-styles'
        style.textContent = [
            '.missav-video-download-section{width:100%;box-sizing:border-box;margin-top:11px;padding-top:11px;border-top:1px solid rgba(245,158,11,.38);color:#e5eef7;}',
            '.missav-video-download-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}',
            '.missav-video-quality{display:inline-flex;align-items:center;gap:7px;color:#d7ffe3;font-size:15px;font-weight:800;}',
            '.missav-video-quality-badge{padding:4px 8px;border-radius:6px;background:#164e3b;color:#bbf7d0;}',
            '.missav-video-download-hint{color:#9fb4c8;font-size:11px;}',
            '.missav-video-download-status{display:block;min-height:18px;margin:9px 0;color:#b8d7e5;font-size:12px;line-height:1.5;}',
            '.missav-video-connection-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 8px;color:#9fb4c8;font-size:11px;}',
            '.missav-video-connection-summary{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '.missav-video-connection-toggle{min-height:25px;padding:0 8px;border:0;border-radius:5px;background:#475569;color:#e2e8f0;font-size:11px;cursor:pointer;white-space:nowrap;}',
            '.missav-video-connection-details{margin:0 0 8px;padding:6px 8px;border:1px solid rgba(148,163,184,.22);border-radius:5px;background:rgba(15,23,42,.6);color:#a5f3fc;font:10px/1.45 Consolas,monospace;white-space:pre-wrap;word-break:break-word;}',
            '.missav-video-download-actions{display:flex;flex-wrap:wrap;gap:7px;}',
            '.missav-video-skip-panel{margin:8px 0;padding:8px;border:1px solid #475569;border-radius:7px;color:#cbd5e1;font-size:11px;}',
            '.missav-video-skip-panel summary{cursor:pointer;color:#fbbf24;font-weight:600;}',
            '.missav-video-skip-row{display:flex;gap:6px;margin-top:8px;}',
            '.missav-video-skip-input{min-width:0;flex:1;padding:6px 8px;border:1px solid #64748b;border-radius:5px;background:#0f172a;color:#e2e8f0;font-size:11px;}',
            '.missav-video-skip-button{padding:6px 9px;border:0;border-radius:5px;background:#b45309;color:#fff;font-size:11px;cursor:pointer;}',
            '.missav-video-download-action{min-height:31px;padding:0 12px;border:0;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;transition:filter .15s,transform .15s;}',
            '.missav-video-download-action:hover{filter:brightness(1.08);transform:translateY(-1px);}',
            '.missav-video-download-primary{background:#38bdf8;color:#082f49;}',
            '.missav-video-download-clear{background:#7f1d1d;color:#fee2e2;}',
            '.missav-video-download-cache{background:#334155;color:#e2e8f0;}',
            '.missav-video-download-115{background:#60a5fa;color:#082f49;}',
            '.missav-video-history{margin-top:12px;padding-top:10px;border-top:1px solid rgba(148,163,184,.22);}',
            '.missav-video-history-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;color:#dbeafe;font-size:12px;font-weight:800;}',
            '.missav-video-history-empty{padding:7px 0;color:#8fa6b8;font-size:11px;}',
            '.missav-video-history-list{display:grid;gap:6px;}',
            '.missav-video-history-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px;border:1px solid rgba(148,163,184,.2);border-radius:6px;background:rgba(15,23,42,.42);}',
            '.missav-video-history-main{min-width:0;flex:1;}',
            '.missav-video-history-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;font-size:11px;}',
            '.missav-video-history-meta{margin-top:3px;color:#8fa6b8;font-size:10px;line-height:1.35;}',
            '.missav-video-history-open,.missav-video-history-more{min-height:26px;padding:0 9px;border:0;border-radius:5px;background:#475569;color:#e2e8f0;font-size:11px;cursor:pointer;white-space:nowrap;}',
            '.missav-video-history-open:hover,.missav-video-history-more:hover{filter:brightness(1.12);}',
            '.missav-video-history-more{display:block;margin:8px auto 0;background:#1d4ed8;color:#dbeafe;}',
            '.missav-video-history-actions{margin-top:8px;}',
            '.missav-video-cache-directory{display:block;margin-top:8px;color:#8fa6b8;font-size:11px;line-height:1.4;}',
            '@media (max-width:560px){.missav-video-download-actions{display:grid;grid-template-columns:1fr 1fr;}.missav-video-download-action{width:100%;}.missav-video-download-115{grid-column:1 / -1;}}'
        ].join('\n')
        document.head.appendChild(style)
    }

    // 新的下载卡片：只显示最高分辨率；视频地址复制按钮已移除。
    function createUrlElement(fileInfo) {
        ensureVideoDownloadStyles()
        const card = document.createElement('div')
        card.className = 'missav-video-download-section'

        const head = document.createElement('div')
        head.className = 'missav-video-download-head'
        const quality = document.createElement('div')
        quality.className = 'missav-video-quality'
        const qualityBadge = document.createElement('span')
        qualityBadge.className = 'missav-video-quality-badge'
        qualityBadge.textContent = fileInfo.display
        quality.appendChild(qualityBadge)
        const qualityText = document.createElement('span')
        const codecInfo = fileInfo && fileInfo.codecInfo
        qualityText.textContent = codecInfo && codecInfo.friendly !== null
            ? codecInfo.label
            : '最高分辨率 · 编码待导出检测'
        qualityText.title = codecInfo && codecInfo.issues && codecInfo.issues.length
            ? codecInfo.issues.join('；') + '；导出时会再次核对实际编码'
            : '编码以导出时从 MP4 实际读取的结果为准'
        quality.appendChild(qualityText)
        head.appendChild(quality)
        const hint = document.createElement('span')
        hint.className = 'missav-video-download-hint'
        hint.textContent = fileInfo.segments.length + ' 个分片 · 已探测 ' +
            (fileInfo.probedVariantCount || 1) + ' 档尺寸 · 支持刷新续传'
        head.appendChild(hint)
        card.appendChild(head)

        const progress = document.createElement('span')
        progress.className = 'missav-video-download-status'
        progress.textContent = '准备下载'
        card.appendChild(progress)

        const skipPanel = document.createElement('details')
        skipPanel.className = 'missav-video-skip-panel'
        const skipSummary = document.createElement('summary')
        skipSummary.textContent = '异常片段处理（手动）'
        skipPanel.appendChild(skipSummary)
        const skipSegmentsStatus = document.createElement('div')
        skipSegmentsStatus.textContent = '下载尚未检测到可跳过的缺失片段。'
        skipSegmentsStatus.style.marginTop = '6px'
        skipPanel.appendChild(skipSegmentsStatus)
        const skipRow = document.createElement('div')
        skipRow.className = 'missav-video-skip-row'
        const skipSegmentsButton = document.createElement('button')
        skipSegmentsButton.className = 'missav-video-skip-button'
        skipSegmentsButton.type = 'button'
        skipSegmentsButton.disabled = true
        skipSegmentsButton.textContent = '强行拼合'
        skipRow.appendChild(skipSegmentsButton)
        skipPanel.appendChild(skipRow)
        card.appendChild(skipPanel)

        const connectionRow = document.createElement('div')
        connectionRow.className = 'missav-video-connection-row'
        const connectionSummary = document.createElement('span')
        connectionSummary.className = 'missav-video-connection-summary'
        connectionSummary.textContent = '连接监控：下载开始后显示'
        const connectionToggle = document.createElement('button')
        connectionToggle.className = 'missav-video-connection-toggle'
        connectionToggle.type = 'button'
        connectionToggle.textContent = '连接详情'
        connectionRow.append(connectionSummary, connectionToggle)
        card.appendChild(connectionRow)
        const connectionDetails = document.createElement('pre')
        connectionDetails.className = 'missav-video-connection-details'
        connectionDetails.hidden = true
        connectionDetails.textContent = '点击下载后，这里会显示并发连接、当前分片、重试次数和失败连接。'
        card.appendChild(connectionDetails)

        const actions = document.createElement('div')
        actions.className = 'missav-video-download-actions'
        const downloadButton = document.createElement('button')
        downloadButton.className = 'missav-video-download-action missav-video-download-primary'
        downloadButton.textContent = '下载视频'
        actions.appendChild(downloadButton)

        const clearButton = document.createElement('button')
        clearButton.className = 'missav-video-download-action missav-video-download-clear'
        clearButton.textContent = '清除当前缓存'

        const cacheButton = document.createElement('button')
        cacheButton.className = 'missav-video-download-action missav-video-download-cache'
        cacheButton.textContent = '清理其他缓存'
        cacheButton.title = '保留当前任务，仅清理其他已暂停或已完成任务'

        const to115Button = document.createElement('button')
        to115Button.className = 'missav-video-download-action missav-video-download-115'
        to115Button.textContent = '转存 115'
        actions.appendChild(to115Button)

        card.appendChild(actions)

        const historySection = document.createElement('div')
        historySection.className = 'missav-video-history'
        const historyHead = document.createElement('div')
        historyHead.className = 'missav-video-history-head'
        const historyTitle = document.createElement('span')
        historyTitle.textContent = '近期下载历史'
        const historyHint = document.createElement('span')
        historyHint.textContent = '默认显示 3 条'
        historyHint.style.color = '#8fa6b8'
        historyHint.style.fontWeight = '500'
        historyHead.appendChild(historyTitle)
        historyHead.appendChild(historyHint)
        historySection.appendChild(historyHead)

        const historyEmpty = document.createElement('div')
        historyEmpty.className = 'missav-video-history-empty'
        historyEmpty.textContent = '正在读取下载历史...'
        historySection.appendChild(historyEmpty)
        const historyList = document.createElement('div')
        historyList.className = 'missav-video-history-list'
        historySection.appendChild(historyList)
        const historyMore = document.createElement('button')
        historyMore.className = 'missav-video-history-more'
        historyMore.type = 'button'
        historyMore.textContent = '加载更多'
        historyMore.style.display = 'none'
        historySection.appendChild(historyMore)

        const cacheDirectoryHint = document.createElement('div')
        cacheDirectoryHint.className = 'missav-video-cache-directory'
        cacheDirectoryHint.textContent = '缓存目录：未设置（首次下载时选择）'
        historySection.appendChild(cacheDirectoryHint)

        const historyActions = document.createElement('div')
        historyActions.className = 'missav-video-download-actions missav-video-history-actions'
        historyActions.appendChild(clearButton)
        historyActions.appendChild(cacheButton)
        const downloadsButton = document.createElement('button')
        downloadsButton.className = 'missav-video-download-action missav-video-download-cache'
        downloadsButton.type = 'button'
        downloadsButton.textContent = '打开下载列表'
        downloadsButton.title = '打开浏览器下载列表，再选择“在文件夹中显示”'
        historyActions.appendChild(downloadsButton)
        const cacheDirectoryButton = document.createElement('button')
        cacheDirectoryButton.className = 'missav-video-download-action missav-video-download-cache'
        cacheDirectoryButton.type = 'button'
        cacheDirectoryButton.textContent = '设置缓存目录'
        cacheDirectoryButton.title = '选择视频分片缓存保存位置'
        historyActions.appendChild(cacheDirectoryButton)
        historySection.appendChild(historyActions)
        card.appendChild(historySection)

        const controls = {
            qualityBadge: qualityBadge,
            qualityText: qualityText,
            downloadButton: downloadButton,
            skipSegmentsStatus: skipSegmentsStatus,
            skipSegmentsButton: skipSegmentsButton,
            clearButton: clearButton,
            cacheButton: cacheButton,
            cacheDirectoryButton: cacheDirectoryButton,
            cacheDirectoryHint: cacheDirectoryHint,
            cacheHint: hint,
            progress: progress,
            connectionSummary: connectionSummary,
            connectionDetails: connectionDetails,
            historyLimit: VIDEO_HISTORY_PAGE_SIZE,
            history: {
                empty: historyEmpty,
                list: historyList,
                moreButton: historyMore
            }
        }
        registerVideoHistoryControls(fileInfo, controls)
        downloadButton.addEventListener('click', () => {
            if (activeVideoDownloads.has(fileInfo.jobId)) {
                pauseVideoDownload(fileInfo)
            } else {
                startOrResumeVideoDownload(fileInfo, controls)
            }
        })
        skipSegmentsButton.addEventListener('click', async () => {
            if (skipSegmentsButton.disabled) return
            skipSegmentsButton.disabled = true
            try {
                await forceAssembleSelectedVideoSegments(fileInfo, controls)
            } catch (error) {
                controls.progress.textContent = '强行拼合失败：' + (error.message || error) + '；缓存仍保留'
            } finally {
                const job = await getVideoJob(fileInfo.jobId).catch(() => null)
                updateVideoSkipPanel(controls, fileInfo.segments, job && job.missingSegments)
            }
        })
        clearButton.addEventListener('click', () => clearVideoDownload(fileInfo, controls))
        cacheButton.addEventListener('click', () => clearOtherVideoCache(fileInfo.jobId, fileInfo, controls))
        downloadsButton.addEventListener('click', openBrowserDownloads)
        connectionToggle.addEventListener('click', () => {
            connectionDetails.hidden = !connectionDetails.hidden
            connectionToggle.textContent = connectionDetails.hidden ? '连接详情' : '收起详情'
        })
        cacheDirectoryButton.addEventListener('click', async () => {
            try {
                await chooseVideoCacheDirectory(controls)
                controls.progress.textContent = '缓存目录已设置，后续视频分片将保存到该目录'
            } catch (error) {
                if (error && error.name === 'AbortError') return
                controls.progress.textContent = '设置缓存目录失败：' + (error.message || error)
            }
        })
        historyMore.addEventListener('click', () => {
            controls.historyLimit += VIDEO_HISTORY_PAGE_SIZE
            refreshVideoCacheSummary(fileInfo, controls)
        })
        to115Button.addEventListener('click', () => submitTo115(fileInfo.url, to115Button))
        restoreVideoDownload(fileInfo, controls)
        refreshVideoCacheSummary(fileInfo, controls)
        refreshVideoCacheDirectoryLabel(controls)
        return card
    }

    function detect115Runtime() {
        const userAgent = String(navigator.userAgent || '')
        const brands = navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)
            ? navigator.userAgentData.brands.map(item => item.brand).join(' ')
            : ''
        const fingerprint = userAgent + ' ' + brands
        const is115Browser = /115Browser/i.test(fingerprint)
        const isEdge = !is115Browser && (/Edg\//i.test(userAgent) || /Microsoft Edge/i.test(brands))
        const isChrome = !is115Browser && !isEdge && (/Chrome|Chromium/i.test(userAgent) || /Google Chrome/i.test(brands))
        return {
            name: is115Browser ? '115浏览器' : isChrome ? 'Chrome' : isEdge ? 'Edge' : /Firefox/i.test(userAgent) ? 'Firefox' : '当前浏览器',
            is115Browser: is115Browser,
            isChrome: isChrome
        }
    }

    function show115Notice(message, type, duration) {
        const palette = {
            info: { background: '#0f3c52', border: '#38bdf8' },
            success: { background: '#14532d', border: '#4ade80' },
            warning: { background: '#713f12', border: '#fbbf24' },
            error: { background: '#7f1d1d', border: '#f87171' }
        }
        const colors = palette[type] || palette.info
        let notice = document.getElementById('missav-115-notice')
        if (!notice) {
            notice = document.createElement('div')
            notice.id = 'missav-115-notice'
            notice.setAttribute('role', 'status')
            notice.setAttribute('aria-live', 'polite')
            notice.style.cssText = 'position:fixed;top:18px;right:18px;z-index:2147483647;display:none;max-width:380px;padding:11px 14px;border:1px solid;border-radius:9px;color:#f8fafc;font:13px/1.55 Arial,sans-serif;white-space:pre-line;box-shadow:0 8px 24px rgba(0,0,0,.28);'
            ;(document.body || document.documentElement).appendChild(notice)
        }
        notice.textContent = message
        notice.setAttribute('role', type === 'error' ? 'alert' : 'status')
        notice.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite')
        notice.style.background = colors.background
        notice.style.borderColor = colors.border
        notice.style.display = 'block'
        clearTimeout(notice._hideTimer)
        notice._hideTimer = setTimeout(() => { notice.style.display = 'none' }, duration || 6000)
    }

    const OFFLINE_HANDOFF_KEY = 'missav115OfflineHandoff'
    function open115OfflineHandoff(taskUrl) {
        const target = 'https://115.com/web/lixian/master/magnet/?url=' + encodeURIComponent(taskUrl)
        if (typeof GM_openInTab === 'function') {
            GM_openInTab(target, { active: true, insert: true })
            return
        }
        const tab = window.open(target, '_blank')
        if (!tab) show115Notice('浏览器阻止了 115 离线页面，请允许弹出窗口后重试。', 'warning', 8000)
    }

    function is115TransferableUrl(value) {
        return /^magnet:\?/i.test(String(value || '').trim())
    }

    function extractNativeMagnetLink(element) {
        if (!element || !element.attributes) return ''
        const values = Array.from(element.attributes).map(attribute => attribute.value)
        const pattern = /magnet:\?[^\s"'<>\\]+/i
        for (const rawValue of values) {
            let value = String(rawValue || '').replace(/&amp;/gi, '&').replace(/\\u0026/gi, '&').replace(/\\\//g, '/')
            try { value = decodeURIComponent(value) } catch (_) {}
            const match = value.match(pattern)
            if (match && is115TransferableUrl(match[0])) return match[0]
        }
        return ''
    }

    function isNativeMissavDownloadLink(anchor) {
        if (!anchor || anchor.dataset.missav115TransferBound === '1') return ''
        return extractNativeMagnetLink(anchor)
    }

    function attachNativeMissav115TransferButtons(root) {
        if (!document.body || !location.hostname.toLowerCase().includes('missav')) return
        const scope = root && root.querySelectorAll ? root : document
        const candidates = []
        if (scope.matches && scope.matches('a[href],[data-magnet],[data-url],[data-href],[onclick]')) candidates.push(scope)
        candidates.push(...scope.querySelectorAll('a[href],[data-magnet],[data-url],[data-href],[onclick]'))
        candidates.forEach(candidate => {
            const taskUrl = isNativeMissavDownloadLink(candidate)
            if (!taskUrl) return
            const row = candidate.closest('tr,li,[class*=download],[class*=torrent],[class*=magnet]')
            const item = row || candidate
            if (item.dataset.missav115TransferBound === '1' ||
                (row && row.querySelector('[data-missav115-transfer-bound="1"]'))) return
            item.dataset.missav115TransferBound = '1'
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'missav-magnet-action missav-native-115-transfer'
            button.textContent = '转存115'
            button.title = '将此磁力链接提交到当前浏览器登录的 115 离线下载'
            button.style.cssText = 'margin-left:7px;cursor:pointer;'
            button.addEventListener('click', () => submitTo115(taskUrl, button))
            const downloadAction = row && Array.from(row.querySelectorAll('a,button')).find(element => {
                const label = String(element.textContent || element.getAttribute('aria-label') || element.title || '').trim()
                return /^(?:下载|download)$/i.test(label) && !element.dataset.missav115TransferBound
            })
            ;(downloadAction || candidate).insertAdjacentElement('afterend', button)
        })
    }

    function installNativeMissav115TransferObserver() {
        if (!document.body || !location.hostname.toLowerCase().includes('missav')) return
        attachNativeMissav115TransferButtons(document)
        if (document.body.dataset.missav115TransferObserver === '1') return
        document.body.dataset.missav115TransferObserver = '1'
        const observer = new MutationObserver(records => {
            records.forEach(record => record.addedNodes.forEach(node => {
                if (node.nodeType === Node.ELEMENT_NODE) attachNativeMissav115TransferButtons(node)
            }))
        })
        observer.observe(document.body, { childList: true, subtree: true })
    }

    function handle115OfflineHandoff() {
        if (!/115\.com$/i.test(location.hostname)) return
        const currentUrl = new URL(location.href)
        const queryTask = currentUrl.searchParams.get('url')
        if (queryTask) {
            sessionStorage.setItem(OFFLINE_HANDOFF_KEY, queryTask)
            if (/\/web\/lixian\/master\/magnet\/?$/i.test(currentUrl.pathname)) {
                location.href = 'https://115.com/?cid=0&offset=0&mode=wangpan'
                return
            }
        }
        const taskUrl = sessionStorage.getItem(OFFLINE_HANDOFF_KEY)
        if (!taskUrl) return
        let attempts = 0
        const fillOfflineInput = () => {
            const input = document.querySelector('#js_offline_new_add') || document.querySelector('input[name="url"], textarea[name="url"]')
            if (!input) {
                attempts += 1
                if (attempts < 30) setTimeout(fillOfflineInput, 500)
                else show115Notice('已打开 115 离线页面，但没有找到输入框，请在当前浏览器登录 115 后重试。', 'warning', 9000)
                return
            }
            input.value = taskUrl
            input.dispatchEvent(new Event('input', { bubbles: true }))
            input.dispatchEvent(new Event('change', { bubbles: true }))
            sessionStorage.removeItem(OFFLINE_HANDOFF_KEY)
            show115Notice('磁力已预填到 115 离线下载，请确认后提交。', 'success', 7000)
        }
        setTimeout(fillOfflineInput, 300)
    }

    // 把指定地址提交到 115 网盘离线下载；只使用当前页面所在浏览器的登录状态。
    // Chrome 页面不能读取另一个 115 浏览器配置文件的 Cookie，因此失败时会明确给出处理路径。
    function submitTo115(taskUrl, btn) {
        const runtime = detect115Runtime()
        const restore = () => {
            btn.disabled = false
            btn.textContent = '转存115'
            btn.style.backgroundColor = ''
        }
        const fail = (msg, offerHandoff) => {
            console.error('[115 转存]', runtime.name, msg)
            const canHandoff = Boolean(offerHandoff && /^magnet:/i.test(taskUrl) && (runtime.isChrome || runtime.is115Browser))
            show115Notice('转存 115 失败（当前：' + runtime.name + '）\n' + msg +
                (canHandoff ? '\n正在打开当前浏览器的 115 离线页面并预填磁力…' : ''), canHandoff ? 'warning' : 'error', 10000)
            restore()
            if (canHandoff) setTimeout(() => open115OfflineHandoff(taskUrl), 250)
        }
        if (!is115TransferableUrl(taskUrl)) {
            restore()
            show115Notice('没有检测到磁力链接，未提交到 115。HTTP/HTTPS 下载链接不会转存。', 'warning', 8000)
            return
        }
        if (typeof GM_xmlhttpRequest !== 'function') {
            fail('脚本没有 GM_xmlhttpRequest 权限，请重新安装/更新脚本。')
            return
        }
        btn.disabled = true
        btn.textContent = '检查 ' + runtime.name + ' 登录...'
        btn.style.backgroundColor = 'lightyellow'
        show115Notice('正在检查 ' + runtime.name + ' 的 115 登录状态…', 'info', 5000)
        // 第一步：取离线下载所需的 sign / time。
        GM_xmlhttpRequest({
            method: 'GET',
            url: 'https://115.com/?ct=offline&ac=space&_=' + Date.now(),
            anonymous: false,
            onload: (res) => {
                let info
                try {
                    info = JSON.parse(res.responseText)
                } catch (e) {
                    return fail(runtime.isChrome
                        ? '当前 Chrome 没有可用的 115 登录状态。115 浏览器的登录 Cookie 不能被 Chrome 页面直接读取，请在 Chrome 登录 115，或改在 115 浏览器打开此页面后重试。'
                        : '当前浏览器没有可用的 115 登录状态，请先在当前浏览器登录 115 后重试。')
                }
                if (!info || !info.sign) {
                    return fail(runtime.isChrome
                        ? '当前 Chrome 未通过 115 登录检查。115 浏览器与 Chrome 的登录状态相互隔离，脚本不能直接借用另一个浏览器的 Cookie；请在 Chrome 登录 115，或在 115 浏览器中打开此页。'
                        : '当前浏览器未通过 115 登录检查，请先登录 115 后重试。')
                }
                // 第二步：提交离线任务
                btn.textContent = '转存中...'
                const body = 'url=' + encodeURIComponent(taskUrl) +
                    '&sign=' + encodeURIComponent(info.sign) +
                    '&time=' + info.time
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: 'https://115.com/web/lixian/?ct=lixian&ac=add_task_url',
                    anonymous: false,
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    data: body,
                    onload: (r2) => {
                        let d
                        try {
                            d = JSON.parse(r2.responseText)
                        } catch (e) {
                            return fail('115 返回异常：' + r2.responseText.slice(0, 100), true)
                        }
                        if (d.state) {
                            btn.textContent = '✓ 已提交'
                            btn.style.backgroundColor = 'lightgreen'
                            show115Notice('已通过当前 ' + runtime.name + ' 的登录状态提交到 115。\n请到 115 网盘「离线下载」查看任务。', 'success', 8000)
                        } else {
                            fail(d.error_msg || d.error || ('被拒绝：' + JSON.stringify(d).slice(0, 120)), true)
                        }
                    },
                    onerror: () => fail('提交请求失败（网络或跨域被拦截）', true)
                })
            },
            onerror: () => fail('连接 115 失败（网络或跨域被拦截）', true)
        })
    }

    // ==================== 115 网盘番号查找 ====================
    // 只查询当前浏览器可用的 115 登录态，不会自动转存或下载。
    function get115SearchKeywords(code) {
        const value = String(code || '')
        const numberPair = value.match(/^(\d{4,8})[-_ ](\d{2,5})(?:$|[^A-Za-z0-9])/)
        if (numberPair) {
            return {
                exact: numberPair[1] + '-' + numberPair[2],
                fallback: numberPair[1] + ' ' + numberPair[2],
                display: numberPair[1] + '-' + numberPair[2]
            }
        }
        const match = value.match(/^([A-Za-z]{2,8})[-_ ]?(\d{1,8})/)
        if (!match) {
            const numberOnly = value.match(/^(\d{2,8})/)
            if (!numberOnly) return { exact: '', fallback: '', display: '' }
            return { exact: numberOnly[1], fallback: numberOnly[1], display: numberOnly[1] }
        }
        const prefix = match[1].toUpperCase()
        const digits = match[2]
        return {
            exact: prefix + '-' + digits,
            fallback: prefix + ' ' + digits,
            display: prefix + '-' + digits
        }
    }

    function is115LoginFailure(response, data) {
        const status = Number(response && response.status) || 0
        if (status === 401) return true
        if (data && (data.state === true || data.state === 1)) return false
        // 成功列表也有is_login、权限、缩略图签名和任意文件名，不能全文搜索login/auth。
        const errors = [data]
        if (data?.data && !Array.isArray(data.data) && typeof data.data === 'object') errors.push(data.data)
        return errors.some(error => {
            if (!error || typeof error !== 'object') return false
            if (['errno', 'errNo', 'errcode', 'error_code', 'code', 'msg_code'].some(key => String(error[key] || '').trim() === '990001')) return true
            if (error.is_login === false || error.is_login === 0 || error.is_login === '0') return true
            return ['error_msg', 'error', 'message', 'msg'].some(key => typeof error[key] === 'string' &&
                /未登[录陆]|登[录陆].{0,8}(?:过期|失效|超时)|请.{0,4}登[录陆]|not\s+logged\s+in|login\s+required|please\s+(?:log\s*in|login)|authentication\s+required|session\s+(?:expired|invalid)|^(?:login|auth|not_login|login_expired|unauthorized)$/i.test(error[key]))
        })
    }

    function request115CloudSearch(keyword) {
        const params = new URLSearchParams({
            search_value: keyword,
            format: 'json',
            aid: '1',
            cid: '0',
            offset: '0',
            limit: '100',
            type: '0'
        })
        const url = 'https://webapi.115.com/files/search?' + params.toString()
        return request115JsonWithPageFallback('GET', url, undefined, 15000).then(data => {
            const payload = data && data.data
            return Array.isArray(payload)
                ? payload
                : Array.isArray(payload && payload.list)
                    ? payload.list
                    : Array.isArray(data && data.list)
                        ? data.list
                        : []
        })
    }

    function get115PageFetch() {
        try {
            if (typeof unsafeWindow !== 'undefined' && unsafeWindow && typeof unsafeWindow.fetch === 'function') return unsafeWindow.fetch.bind(unsafeWindow)
        } catch (error) {}
        try {
            if (typeof window !== 'undefined' && typeof window.fetch === 'function') return window.fetch.bind(window)
        } catch (error) {}
        return null
    }

    function request115JsonFromPage(method, url, data, timeout) {
        return new Promise((resolve, reject) => {
            const pageFetch = get115PageFetch()
            if (!pageFetch) {
                reject({ type: 'network', status: 0, message: '当前页面没有可用的 115 fetch 会话' })
                return
            }
            const controller = typeof AbortController === 'function' ? new AbortController() : null
            const timer = setTimeout(() => controller && controller.abort(), timeout || 20000)
            const options = {
                method: method || 'GET',
                credentials: 'include',
                headers: { Accept: 'application/json' }
            }
            if (controller) options.signal = controller.signal
            if (data !== undefined && data !== null) {
                options.body = data
                options.headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
            }
            pageFetch(url, options).then(async response => {
                const text = await response.text()
                let payload
                try { payload = JSON.parse(text || '{}') } catch (error) {
                    throw {
                        type: 'server', status: Number(response.status) || 0,
                        message: '115 返回的不是有效 JSON（HTTP ' + response.status + '）',
                        responseText: String(text || '').slice(0, 180)
                    }
                }
                if (is115LoginFailure(response, payload)) {
                    throw { type: 'auth', message: '当前 115 网页没有可用的登录状态' }
                }
                if (Number(response.status) >= 400 || payload.state === false || payload.state === 0) {
                    throw {
                        type: 'server', status: Number(response.status) || 0,
                        message: payload.error_msg || payload.error || payload.message || payload.msg || ('115 请求失败（HTTP ' + response.status + '）'),
                        response: payload
                    }
                }
                return payload
            }).then(resolve).catch(error => {
                if (error && error.name === 'AbortError') {
                    reject({ type: 'network', status: 0, message: '115 网页请求超时' })
                    return
                }
                reject(error && error.type ? error : { type: 'network', status: 0, message: '115 网页请求失败（登录态或跨域被拦截）', cause: error })
            }).finally(() => clearTimeout(timer))
        })
    }

    function request115Json(method, url, data, timeout) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject({ type: 'unsupported', message: '脚本没有 GM_xmlhttpRequest 权限' })
                return
            }
            const options = {
                method: method || 'GET',
                url: url,
                anonymous: false,
                withCredentials: true,
                timeout: timeout || 20000,
                headers: { Accept: 'application/json', Referer: 'https://115.com/' },
                onload: response => {
                    let payload
                    try {
                        payload = JSON.parse(response.responseText || '{}')
                    } catch (error) {
                        reject({
                            type: 'server',
                            status: Number(response.status) || 0,
                            message: '115 返回的不是有效 JSON（HTTP ' + response.status + '）',
                            responseText: String(response.responseText || '').slice(0, 180)
                        })
                        return
                    }
                    if (is115LoginFailure(response, payload)) {
                        reject({ type: 'auth', message: '当前浏览器没有可用的 115 登录状态' })
                        return
                    }
                    if (Number(response.status) >= 400 || payload.state === false || payload.state === 0) {
                        reject({
                            type: 'server',
                            status: Number(response.status) || 0,
                            message: payload.error_msg || payload.error || payload.message || payload.msg || ('115 请求失败（HTTP ' + response.status + '）'),
                            response: payload
                        })
                        return
                    }
                    resolve(payload)
                },
                ontimeout: () => reject({ type: 'network', status: 0, message: '115 请求超时' }),
                onabort: () => reject({ type: 'network', status: 0, message: '115 请求已中止' }),
                onerror: () => reject({ type: 'network', status: 0, message: '115 请求失败（网络或跨域被拦截）' })
            }
            if (data !== undefined && data !== null) {
                options.data = data
                options.headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
            }
            GM_xmlhttpRequest(options)
        })
    }

    async function request115JsonWithPageFallback(method, url, data, timeout) {
        const isWebApi = /^https:\/\/webapi\.115\.com\//i.test(String(url || ''))
        const is115Page = /(?:^|\.)115\.com$/i.test(String(location.hostname || ''))
        if (isWebApi && is115Page) {
            try {
                return await request115JsonFromPage(method, url, data, timeout)
            } catch (error) {
                if (error && (error.type === 'auth' || error.type === 'server')) throw error
            }
        }
        return request115Json(method, url, data, timeout)
    }

    async function request115JsonWithRetry(method, url, data, timeout, attempts) {
        const maxAttempts = Math.max(1, Number(attempts) || 1)
        let lastError = null
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                return await request115JsonWithPageFallback(method, url, data, timeout)
            } catch (error) {
                lastError = error
                if (error && error.type === 'auth') throw error
                if (attempt < maxAttempts) {
                    await new Promise(resolve => setTimeout(resolve, 500 * attempt))
                }
            }
        }
        throw lastError || new Error('115请求失败')
    }

    let localSyncParentRenameQueue = Promise.resolve()
    let localSyncParentRenamePollTimer = null
    let localSyncParentRenamePollBusy = false
    let localSyncParentRenamePollCid = ''
    let localSyncParentRenameSnapshot = new Map()
    const LOCAL_SYNC_PARENT_RENAME_POLL_INTERVAL = 2500

    function is115BatchRenameUrl(url) {
        return /\/files\/batch_rename(?:[?#]|$)/i.test(String(url || ''))
    }

    function parse115BatchRenameBody(body) {
        if (!body) return []
        let pairs = []
        try {
            if (typeof body === 'string') {
                pairs = Array.from(new URLSearchParams(body).entries())
            } else if (typeof body.entries === 'function') {
                pairs = Array.from(body.entries())
            }
        } catch (error) { return [] }
        return pairs.map(pair => {
            const key = String(pair[0] || '')
            const match = key.match(/^files_new_name\[([^\]]+)\]$/i)
            return match ? { fileId: String(match[1]), name: String(pair[1] || '').trim() } : null
        }).filter(item => item && item.fileId && item.name)
    }

    function get115CurrentFolderCid() {
        const match = String(location.href || '').match(/[?&#]cid=(\d+)/i)
        if (match && match[1] !== '0') return String(match[1])
        // 文件列表可能放在同源子页面中，面板仅在顶层运行时仍需读取正在浏览的目录。
        const frames = (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).frames
        for (let index = 0; index < frames.length && index < 32; index += 1) {
            try {
                const childMatch = String(frames[index].location.href).match(/[?&#]cid=(\d+)/i)
                if (childMatch && childMatch[1] !== '0') return childMatch[1]
            } catch (error) {}
        }
        return match ? String(match[1]) : ''
    }

    function remove115VideoExtension(name) {
        return String(name || '').trim().replace(/\.(?:mp4|m4v|mkv|wmv|avi|mov|flv|ts|m2ts|webm|mpeg|mpg|3gp|rmvb|vob)$/i, '').trim()
    }

    async function find115ParentForRenamedVideo(entry) {
        const candidateCids = []
        try {
            const rawItems = await request115CloudSearch(entry.name)
            rawItems.map(normalize115File).forEach(item => {
                const sameId = entry.fileId && item.fileId && String(item.fileId) === String(entry.fileId)
                const sameName = get115FileNameKey(item.name) === get115FileNameKey(entry.name)
                if (!item.isFolder && item.parentCid && (sameId || sameName)) candidateCids.push(String(item.parentCid))
            })
        } catch (error) {}
        const currentCid = get115CurrentFolderCid()
        if (currentCid) candidateCids.push(currentCid)
        const uniqueCids = Array.from(new Set(candidateCids.filter(cid => /^\d+$/.test(cid) && cid !== '0')))
        for (const parentCid of uniqueCids) {
            try {
                const children = await request115FolderChildren(parentCid)
                const file = children.find(item => {
                    if (item.isFolder) return false
                    const sameId = entry.fileId && item.fileId && String(item.fileId) === String(entry.fileId)
                    const sameName = get115FileNameKey(item.name) === get115FileNameKey(entry.name)
                    return sameId || sameName
                })
                if (file) return { parentCid: parentCid, parentName: file.parentName || '' }
            } catch (error) {}
        }
        return null
    }

    async function sync115ParentFolderNameFromVideoRename(entry) {
        if (!getLocalSyncBooleanSetting(LOCAL_SYNC_PARENT_RENAME_SYNC_KEY, false)) return
        if (!entry || !LOCAL_SYNC_VIDEO_EXTENSIONS.test(entry.name)) return
        const parentName = remove115VideoExtension(entry.name)
        if (!parentName) return
        const parent = entry.parentCid
            ? entry
            : await find115ParentForRenamedVideo(entry)
        if (!parent || !parent.parentCid || parent.parentCid === '0') {
            throw new Error('无法确认视频所在的上级目录，已跳过自动改名')
        }
        const currentName = String(parent.parentName || '').split(/[\\/]/).filter(Boolean).pop() || ''
        if (currentName && get115FileNameKey(currentName) === get115FileNameKey(parentName)) return
        const body = new URLSearchParams([[ 'files_new_name[' + String(parent.parentCid) + ']', parentName ]]).toString()
        await request115JsonWithPageFallback('POST', 'https://webapi.115.com/files/batch_rename', body)
        show115Notice('已同步：上级目录已改为“' + parentName + '”。', 'success', 6000)
    }

    async function poll115CurrentFolderVideoRenames() {
        if (!getLocalSyncBooleanSetting(LOCAL_SYNC_PARENT_RENAME_SYNC_KEY, false)) {
            localSyncParentRenamePollCid = ''
            localSyncParentRenameSnapshot = new Map()
            return
        }
        const parentCid = get115CurrentFolderCid()
        if (!parentCid || parentCid === '0' || localSyncParentRenamePollBusy) return
        localSyncParentRenamePollBusy = true
        try {
            const items = await request115FolderChildren(parentCid)
            const nextSnapshot = new Map()
            items.filter(item => !item.isFolder && item.isVideo && item.fileId).forEach(item => {
                nextSnapshot.set(String(item.fileId), {
                    name: item.name,
                    parentName: item.parentName || '',
                    parentCid: parentCid
                })
            })
            if (localSyncParentRenamePollCid !== parentCid) {
                localSyncParentRenamePollCid = parentCid
                localSyncParentRenameSnapshot = nextSnapshot
                return
            }
            nextSnapshot.forEach((current, fileId) => {
                const previous = localSyncParentRenameSnapshot.get(fileId)
                if (!previous || get115FileNameKey(previous.name) === get115FileNameKey(current.name)) return
                if (!LOCAL_SYNC_VIDEO_EXTENSIONS.test(current.name)) return
                schedule115ParentFolderRename(Object.assign({ fileId: fileId }, current))
            })
            localSyncParentRenameSnapshot = nextSnapshot
        } catch (error) {
            // 网络暂时异常时保留上一轮快照，下一轮继续检测。
        } finally {
            localSyncParentRenamePollBusy = false
        }
    }

    function schedule115ParentFolderRename(entry) {
        localSyncParentRenameQueue = localSyncParentRenameQueue
            .then(() => sync115ParentFolderNameFromVideoRename(entry))
            .catch(error => {
                show115Notice('视频已改名，但上级目录同步失败：' + (error && error.message || error || '未知错误'), 'warning', 8000)
            })
    }

    function install115ParentRenameSync(childWindow) {
        if (!is115UserPage() || typeof unsafeWindow === 'undefined') return
        const pageWindow = childWindow || unsafeWindow
        if (pageWindow.__missav115ParentRenameHookInstalled) return
        pageWindow.__missav115ParentRenameHookInstalled = true
        try {
            const nativeFetch = pageWindow.fetch
            if (typeof nativeFetch === 'function') {
                pageWindow.fetch = function(input, init) {
                    const url = typeof input === 'string' ? input : input && input.url
                    const body = init && init.body !== undefined ? init.body : input && input.body
                    const result = nativeFetch.apply(this, arguments)
                    if (is115BatchRenameUrl(url)) {
                        Promise.resolve(result).then(response => {
                            if (!response || !response.ok) return
                            parse115BatchRenameBody(body).filter(item => LOCAL_SYNC_VIDEO_EXTENSIONS.test(item.name)).forEach(schedule115ParentFolderRename)
                        }).catch(() => {})
                    }
                    return result
                }
            }
            const xhrPrototype = pageWindow.XMLHttpRequest && pageWindow.XMLHttpRequest.prototype
            if (xhrPrototype && !xhrPrototype.__missav115ParentRenameHookInstalled) {
                const nativeOpen = xhrPrototype.open
                const nativeSend = xhrPrototype.send
                const metadata = new WeakMap()
                xhrPrototype.open = function(method, url) {
                    metadata.set(this, { url: String(url || '') })
                    return nativeOpen.apply(this, arguments)
                }
                xhrPrototype.send = function(body) {
                    const info = metadata.get(this)
                    if (info && is115BatchRenameUrl(info.url)) {
                        this.addEventListener('load', () => {
                            if (Number(this.status) >= 200 && Number(this.status) < 300) {
                                parse115BatchRenameBody(body).filter(item => LOCAL_SYNC_VIDEO_EXTENSIONS.test(item.name)).forEach(schedule115ParentFolderRename)
                            }
                        }, { once: true })
                    }
                    return nativeSend.apply(this, arguments)
                }
                xhrPrototype.__missav115ParentRenameHookInstalled = true
            }
            // 子页面只安装轻量的改名监听，面板、数据库和轮询统一由顶层维护。
            for (let index = 0; index < pageWindow.frames.length && index < 32; index += 1) {
                try { install115ParentRenameSync(pageWindow.frames[index]) } catch (error) {}
            }
            if (childWindow) return
            pageWindow.document.addEventListener('load', event => {
                if (event.target?.tagName === 'IFRAME') {
                    try { install115ParentRenameSync(event.target.contentWindow) } catch (error) {}
                }
            }, true)
            if (!localSyncParentRenamePollTimer) {
                poll115CurrentFolderVideoRenames()
                localSyncParentRenamePollTimer = setInterval(poll115CurrentFolderVideoRenames, LOCAL_SYNC_PARENT_RENAME_POLL_INTERVAL)
                pageWindow.addEventListener('popstate', () => {
                    localSyncParentRenamePollCid = ''
                    localSyncParentRenameSnapshot = new Map()
                })
                pageWindow.addEventListener('hashchange', () => {
                    localSyncParentRenamePollCid = ''
                    localSyncParentRenameSnapshot = new Map()
                })
            }
        } catch (error) {
            console.warn('[MissAV 115] 无法安装视频改名同步监听：', error)
        }
    }

    function get115ListFromPayload(payload) {
        const data = payload && payload.data
        return Array.isArray(data)
            ? data
            : Array.isArray(data && data.list)
                ? data.list
                : Array.isArray(data && data.data)
                    ? data.data
                : Array.isArray(payload && payload.list)
                    ? payload.list
                    : []
    }

    function get115FolderCidFromPayload(payload) {
        const candidates = []
        const add = value => {
            if (value === undefined || value === null) return
            const text = String(value).trim()
            if (text) candidates.push(text)
        }
        const addObject = value => {
            if (!value || typeof value !== 'object') return
            ;['cid', 'file_id', 'cate_id', 'folder_id', 'category_id'].forEach(key => add(value[key]))
        }
        addObject(payload)
        const data = payload && payload.data
        addObject(data)
        if (Array.isArray(data)) data.forEach(addObject)
        else if (data && Array.isArray(data.data)) data.data.forEach(addObject)
        const cid = candidates.find(value => /^\d+$/.test(value))
        return cid || ''
    }

    function is115FolderItem(item) {
        if (!item || typeof item !== 'object') return false
        const fileType = item.file_type ?? item.fileType ?? item.kind
        const dirFlag = item.is_dir ?? item.is_folder ?? item.is_directory
        if (dirFlag === true || String(dirFlag) === '1') return true
        if (['0', 'folder', 'dir', 'directory'].includes(String(fileType ?? '').toLowerCase())) return true
        // 115旧网页接口用 {cid, n} 表示目录、用 {fid, n} 表示文件。
        const folderId = item.cid ?? item.category_id ?? item.cate_id ?? item.folder_id
        const fileId = item.file_id ?? item.fid ?? item.fileId
        return folderId !== undefined && folderId !== null && String(folderId).trim() !== '' &&
            (fileId === undefined || fileId === null || String(fileId).trim() === '')
    }

    function normalize115File(item) {
        const name = String(item && (item.file_name || item.name || item.n || item.fileName) || '').trim()
        const pickCode = String(item && (item.pick_code || item.pickcode || item.pc) || '').trim()
        const sizeValue = item && (item.file_size ?? item.size ?? item.fsize ?? item.s ?? item.fileSize ?? item.size_bytes)
        const sizeBytes = parse115SizeBytes(sizeValue)
        const sizeBytesExact = /^\d+$/.test(String(sizeValue ?? '').trim().replace(/,/g, ''))
        const sizeBytesKnown = sizeBytesExact || /^\d+(?:\.\d+)?\s*(?:[KMGT]i?B|B)$/i.test(String(sizeValue ?? '').trim())
        const sha1 = String(item && (item.sha1 || item.sha || item.file_sha1) || '').trim().toLowerCase()
        const path = String(item && (item.parent_name || item.path || item.parent_path) || '').trim()
        const parentName = String(item && (item.parent_name || item.parentName) || '').trim()
        const isFolder = is115FolderItem(item)
        const mime = String(item && (item.mime_type || item.mime || item.content_type || item.category) || '').toLowerCase()
        const lowerName = name.toLowerCase()
        const isImage = /\.(?:jpe?g|png|gif|webp|bmp|svg|avif|heic|tiff?)(?:$|[?#])/i.test(lowerName) ||
            /image|photo|picture/.test(mime)
        const isVideo = !isFolder && !isImage && (
            /\.(?:mp4|m4v|mkv|avi|mov|wmv|flv|ts|m2ts|webm|mpeg|mpg|3gp|rmvb|vob)(?:$|[?#])/i.test(lowerName) ||
            /video|movie|hls/.test(mime) ||
            String(item && (item.iv ?? item.is_video ?? item.isVideo) || '') === '1' ||
            item && (item.is_video === true || item.isVideo === true)
        )
        const parentValue = item && (item.parent_cid ?? item.parent_id ?? item.pid ?? item.cid)
        const parentCid = parentValue === undefined || parentValue === null ? '' : String(parentValue).trim()
        const folderValue = item && (item.cid ?? item.file_id ?? item.fid ?? item.id)
        const folderCid = isFolder && folderValue !== undefined && folderValue !== null
            ? String(folderValue).trim()
            : ''
        const fileValue = item && (item.file_id ?? item.fid ?? item.id)
        const fileId = fileValue === undefined || fileValue === null ? '' : String(fileValue).trim()
        return { name: name || '未命名文件', pickCode, sizeBytes, sizeBytesExact, sizeBytesKnown, sha1, path, parentName, parentCid, folderCid, fileId, isFolder, isImage, isVideo }
    }

    function parse115SizeBytes(value) {
        if (typeof value === 'number' && Number.isFinite(value)) return value
        const text = String(value ?? '').trim().replace(/,/g, '')
        if (!text) return 0
        const plain = Number(text)
        if (Number.isFinite(plain)) return plain
        const match = text.match(/^(\d+(?:\.\d+)?)\s*(B|KB|KIB|MB|MIB|GB|GIB|TB|TIB)$/i)
        if (!match) return 0
        const units = { B: 0, KB: 1, KIB: 1, MB: 2, MIB: 2, GB: 3, GIB: 3, TB: 4, TIB: 4 }
        return Number(match[1]) * Math.pow(1024, units[match[2].toUpperCase()] || 0)
    }

    function format115FileSize(bytes) {
        const value = Number(bytes) || 0
        if (!value) return '容量未知'
        const units = ['B', 'KB', 'MB', 'GB', 'TB']
        let index = 0
        let current = value
        while (current >= 1024 && index < units.length - 1) {
            current /= 1024
            index += 1
        }
        return current.toFixed(index ? (current >= 10 ? 1 : 2) : 0) + ' ' + units[index]
    }

    function get115FileNameKey(name) {
        let text = String(name || '').trim()
        try {
            text = text.normalize('NFKC')
        } catch (error) {
            // 某些旧浏览器没有 String.prototype.normalize，使用原始文件名即可。
        }
        return text.replace(/\s+/g, ' ').toUpperCase()
    }

    function prefer115File(current, candidate) {
        if (!current) return candidate
        const currentPlayable = Boolean(current.pickCode)
        const candidatePlayable = Boolean(candidate.pickCode)
        if (currentPlayable !== candidatePlayable) {
            return candidatePlayable ? candidate : current
        }
        const currentSize = Number(current.sizeBytes) || 0
        const candidateSize = Number(candidate.sizeBytes) || 0
        if (candidateSize > currentSize) return candidate
        return current
    }

    function filter115VideoResults(items, keyword) {
        const match = String(keyword || '').match(/^([A-Z]{2,8})[-_ ]?(\d{1,8})$/i)
        const prefix = match ? match[1].toUpperCase() : ''
        const number = match ? String(Number(match[2])) : ''
        const exactPattern = prefix && number
            ? new RegExp(prefix + '[^A-Z0-9]{0,5}0*' + number + '(?!\\d)', 'i')
            : null
        const normalized = (Array.isArray(items) ? items : [])
            .map(normalize115File)
            .filter(item => item.name && item.isVideo)
        const exact = exactPattern ? normalized.filter(item => exactPattern.test(item.name)) : []
        const selected = exactPattern ? exact : normalized
        // 115 搜索接口偶尔会把同一个文件返回两次：一条有 pick_code，另一条没有。
        // 不能用 pick_code 作为唯一键，否则无效记录会和可播放记录同时显示。
        const unique = new Map()
        selected.forEach(item => {
            const key = get115FileNameKey(item.name)
            unique.set(key, prefer115File(unique.get(key), item))
        })
        // 没有 pick_code 的记录无法拼出 115vod 播放地址，不再展示为可播放卡片。
        return Array.from(unique.values())
            .filter(item => item.pickCode)
            .slice(0, 20)
    }

    function search115CloudByPriority(keys, onFallback) {
        return request115CloudSearch(keys.exact).then(rawItems => {
            const exactItems = filter115VideoResults(rawItems, keys.exact)
            if (exactItems.length || !keys.fallback || keys.fallback === keys.exact) {
                return { items: exactItems, keyword: keys.exact }
            }
            if (typeof onFallback === 'function') onFallback()
            return request115CloudSearch(keys.fallback).then(fallbackItems => ({
                items: filter115VideoResults(fallbackItems, keys.fallback),
                keyword: keys.fallback
            }))
        })
    }

    function open115VideoFile(item, keyword) {
        if (!item || !item.pickCode) {
            show115Notice('该文件没有可用的 115 播放标识，无法打开播放页。', 'warning', 7000)
            return
        }
        const target = 'https://115vod.com/?pickcode=' + encodeURIComponent(item.pickCode) + '&share_id=0'
        if (typeof GM_openInTab === 'function') {
            GM_openInTab(target, { active: true, insert: true })
            return
        }
        const tab = window.open(target, '_blank', 'noopener')
        if (!tab) show115Notice('浏览器阻止了 115 播放页，请允许打开新标签页后重试。', 'warning', 7000)
    }

    function open115ParentFolder(item, keyword) {
        const target = item && item.parentCid
            ? 'https://115.com/?cid=' + encodeURIComponent(item.parentCid) + '&offset=0&mode=wangpan'
            : 'https://115.com/?ct=search&search_value=' + encodeURIComponent(keyword || (item && item.name) || '')
        if (typeof GM_openInTab === 'function') {
            GM_openInTab(target, { active: true, insert: true })
            return
        }
        const tab = window.open(target, '_blank', 'noopener')
        if (!tab) show115Notice('浏览器阻止了 115 文件夹页面，请允许打开新标签页后重试。', 'warning', 7000)
    }

    // ==================== 115 本地媒体/字幕同步 ====================
    // 浏览器安全模型不允许脚本静默遍历任意本地目录，因此这里使用用户主动授权的目录句柄。
    const LOCAL_SYNC_DB = 'missav-115-local-sync-v1'
    const LOCAL_SYNC_STORE = 'state'
    const LOCAL_SYNC_HANDLE_KEY = 'directory-handle'
    const LOCAL_SYNC_HANDLES_KEY = 'directory-handles'
    const LOCAL_SYNC_TASK_KEY = 'sync-task-v1'
    const LOCAL_SYNC_SCAN_KEY = 'scan-state-v1'
    const LOCAL_SYNC_LEASE_KEY = 'sync-lease-v1'
    const LOCAL_SYNC_LEASE_TTL = 120000
    const LOCAL_SYNC_LEASE_RENEW_INTERVAL = 30000
    const LOCAL_SYNC_TASK_VERSION = 1
    const LOCAL_SYNC_CONFIRM_INTERVAL = 60000
    const LOCAL_SYNC_CONFIRM_MAX_ATTEMPTS = 10
    const LOCAL_SYNC_UPLOAD_TIMEOUT = 1800000
    const LOCAL_SYNC_CONCURRENCY = 2
    const localSyncWebLibraries = new WeakMap()
    const LOCAL_SYNC_CHANNEL = 'missav-115-local-sync-v1'
    const LOCAL_SYNC_VIDEO_EXTENSIONS = /\.(mp4|m4v|mkv|wmv|avi|mov|flv|ts|m2ts|webm|mpeg|mpg|3gp|rmvb|vob)$/i
    const LOCAL_SYNC_SUBTITLE_EXTENSIONS = /\.(srt|ass|ssa|vtt|sup)$/i
    const LOCAL_SYNC_CODE_RE = /(^|[^A-Za-z0-9])([A-Za-z]{2,10})[-_ ]?(\d{2,8})(?=[^A-Za-z0-9]|$)/i
    const LOCAL_SYNC_NUMBER_PAIR_RE = /(^|[^A-Za-z0-9])(\d{4,8})[-_ ](\d{2,5})(?=[^A-Za-z0-9]|$)/
    const LOCAL_SYNC_NUMBER_RE = /(^|[^A-Za-z0-9])(\d{2,8})(?=[^A-Za-z0-9]|$)/i
    const LOCAL_SYNC_TARGET_CID_KEY = 'missav-115-local-sync-target-cid'
    const LOCAL_SYNC_HIDE_EXISTING_KEY = 'missav-115-local-sync-hide-existing'
    const LOCAL_SYNC_EXCLUDED_KEY = 'missav-115-local-sync-excluded'
    const LOCAL_SYNC_PARENT_RENAME_SYNC_KEY = 'missav-115-local-sync-parent-rename'
    const LOCAL_SYNC_TOGGLE_TOP_KEY = 'missav-115-local-sync-toggle-top'
    const LOCAL_SYNC_TOGGLE_LEFT_KEY = 'missav-115-local-sync-toggle-left'
    const LOCAL_SYNC_CARD_TOP_KEY = 'missav-115-local-sync-card-top'
    const LOCAL_SYNC_CARD_LEFT_KEY = 'missav-115-local-sync-card-left'
    let localSyncState = null
    let localSyncChannel = null
    let localSyncEnsureObserver = null
    let localSyncEnsureTimer = null
    let localSyncEnsureInterval = null

    function is115UserPage() {
        return /^(?:www\.)?115\.com$/i.test(location.hostname)
    }

    function openLocalSyncDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('当前浏览器不支持 IndexedDB，无法记住本地目录授权'))
                return
            }
            const request = indexedDB.open(LOCAL_SYNC_DB, 1)
            request.onupgradeneeded = () => {
                const db = request.result
                if (!db.objectStoreNames.contains(LOCAL_SYNC_STORE)) db.createObjectStore(LOCAL_SYNC_STORE)
            }
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error || new Error('无法打开本地同步设置'))
        })
    }

    function saveLocalSyncDirectoryHandles(entries) {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            const handles = (Array.isArray(entries) ? entries : [])
                .map(entry => entry && entry.handle ? entry.handle : entry)
                .filter(Boolean)
            tx.objectStore(LOCAL_SYNC_STORE).put(handles, LOCAL_SYNC_HANDLES_KEY)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { const error = tx.error || new Error('无法保存本地目录授权'); db.close(); reject(error) }
        }))
    }

    function loadLocalSyncDirectoryHandles() {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readonly')
            const store = tx.objectStore(LOCAL_SYNC_STORE)
            const request = store.get(LOCAL_SYNC_HANDLES_KEY)
            request.onsuccess = () => {
                if (Array.isArray(request.result) && request.result.length) {
                    resolve(request.result.filter(Boolean))
                    return
                }
                const legacyRequest = store.get(LOCAL_SYNC_HANDLE_KEY)
                legacyRequest.onsuccess = () => resolve(legacyRequest.result ? [legacyRequest.result] : [])
                legacyRequest.onerror = () => reject(legacyRequest.error || new Error('无法读取本地目录授权'))
            }
            request.onerror = () => reject(request.error || new Error('无法读取本地目录授权'))
            tx.oncomplete = () => db.close()
            tx.onerror = () => { db.close(); reject(tx.error || new Error('无法读取本地目录授权')) }
        }))
    }

    function saveLocalSyncTask(task) {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            tx.objectStore(LOCAL_SYNC_STORE).put(task, LOCAL_SYNC_TASK_KEY)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { const error = tx.error || new Error('无法保存本地同步任务'); db.close(); reject(error) }
        }))
    }

    function loadLocalSyncTask() {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readonly')
            const request = tx.objectStore(LOCAL_SYNC_STORE).get(LOCAL_SYNC_TASK_KEY)
            request.onsuccess = () => resolve(request.result || null)
            request.onerror = () => reject(request.error || new Error('无法读取本地同步任务'))
            tx.oncomplete = () => db.close()
            tx.onerror = () => { db.close(); reject(tx.error || new Error('无法读取本地同步任务')) }
        }))
    }

    function clearLocalSyncTask() {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            tx.objectStore(LOCAL_SYNC_STORE).delete(LOCAL_SYNC_TASK_KEY)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { const error = tx.error || new Error('无法清除本地同步任务'); db.close(); reject(error) }
        }))
    }

    function saveLocalSyncScan(scan) {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            tx.objectStore(LOCAL_SYNC_STORE).put(scan, LOCAL_SYNC_SCAN_KEY)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { const error = tx.error || new Error('无法保存本地扫描结果'); db.close(); reject(error) }
        }))
    }

    function loadLocalSyncScan() {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readonly')
            const request = tx.objectStore(LOCAL_SYNC_STORE).get(LOCAL_SYNC_SCAN_KEY)
            request.onsuccess = () => resolve(request.result || null)
            request.onerror = () => reject(request.error || new Error('无法读取本地扫描结果'))
            tx.oncomplete = () => db.close()
            tx.onerror = () => { db.close(); reject(tx.error || new Error('无法读取本地扫描结果')) }
        }))
    }

    function clearLocalSyncScan() {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            tx.objectStore(LOCAL_SYNC_STORE).delete(LOCAL_SYNC_SCAN_KEY)
            tx.oncomplete = () => { db.close(); resolve() }
            tx.onerror = () => { const error = tx.error || new Error('无法清除本地扫描结果'); db.close(); reject(error) }
        }))
    }

    function createLocalSyncLeaseOwner() {
        try {
            if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
        } catch (error) {}
        return String(Date.now()) + '-' + Math.random().toString(36).slice(2)
    }

    function updateLocalSyncLease(owner, action) {
        return openLocalSyncDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_SYNC_STORE, 'readwrite')
            const store = tx.objectStore(LOCAL_SYNC_STORE)
            let result = false
            const request = store.get(LOCAL_SYNC_LEASE_KEY)
            request.onsuccess = () => {
                const current = request.result || null
                const now = Date.now()
                if (action === 'release') {
                    if (current && current.owner === owner) { store.delete(LOCAL_SYNC_LEASE_KEY); result = true }
                    else result = !current
                    return
                }
                if (action === 'force') {
                    store.put({ owner: owner, expiresAt: now + LOCAL_SYNC_LEASE_TTL }, LOCAL_SYNC_LEASE_KEY)
                    result = true
                    return
                }
                const ownedByOther = current && current.owner !== owner && Number(current.expiresAt) > now
                if (ownedByOther) return
                store.put({ owner: owner, expiresAt: now + LOCAL_SYNC_LEASE_TTL }, LOCAL_SYNC_LEASE_KEY)
                result = true
            }
            request.onerror = () => reject(request.error || new Error('无法读取本地同步锁'))
            tx.oncomplete = () => { db.close(); resolve(result) }
            tx.onerror = () => { db.close(); reject(tx.error || new Error('无法更新本地同步锁')) }
        }))
    }

    function acquireLocalSyncLease(owner, force) {
        return updateLocalSyncLease(owner, force ? 'force' : 'acquire')
    }

    function renewLocalSyncLease(owner) {
        return updateLocalSyncLease(owner, 'renew')
    }

    function releaseLocalSyncLease(owner) {
        return updateLocalSyncLease(owner, 'release')
    }

    async function chooseLocalSyncDirectory() {
        if (typeof window.showDirectoryPicker !== 'function') {
            throw new Error('当前浏览器不支持本地目录授权，请使用支持 File System Access API 的 Chrome/115 浏览器')
        }
        const handle = await window.showDirectoryPicker({ mode: 'read' })
        if (!handle) throw new Error('没有选择本地目录')
        const permission = handle.requestPermission
            ? await handle.requestPermission({ mode: 'read' })
            : 'granted'
        if (permission !== 'granted') throw new Error('没有获得本地目录读取权限')
        return handle
    }

    async function hasLocalSyncPermission(handle, requestPermission) {
        if (!handle) return false
        if (typeof handle.queryPermission === 'function' && await handle.queryPermission({ mode: 'read' }) === 'granted') return true
        if (!requestPermission || typeof handle.requestPermission !== 'function') return false
        return await handle.requestPermission({ mode: 'read' }) === 'granted'
    }

    function normalizeLocalSyncCode(prefix, digits) {
        return String(prefix || '').toUpperCase() + '-' + String(digits || '')
    }

    function extractLocalSyncCodeFromName(name) {
        const text = String(name || '')
        const match = text.match(LOCAL_SYNC_CODE_RE)
        if (match) return normalizeLocalSyncCode(match[2], match[3])
        const numberPair = text.match(LOCAL_SYNC_NUMBER_PAIR_RE)
        if (numberPair) return numberPair[2] + '-' + numberPair[3]
        const numberOnly = text.match(LOCAL_SYNC_NUMBER_RE)
        return numberOnly ? numberOnly[2] : ''
    }

    function extractLocalSyncFile(file, fileHandle, relativePath) {
        const name = String(file && file.name || '').trim()
        if (!name || (!LOCAL_SYNC_VIDEO_EXTENSIONS.test(name) && !LOCAL_SYNC_SUBTITLE_EXTENSIONS.test(name))) return null
        const code = extractLocalSyncCodeFromName(name)
        if (!code) return null
        return {
            id: String(relativePath || name) + '|' + name + '|' + String(file.lastModified || 0) + '|' + String(file.size || 0),
            file: file,
            fileHandle: fileHandle,
            name: name,
            relativePath: relativePath || name,
            code: code,
            kind: LOCAL_SYNC_VIDEO_EXTENSIONS.test(name) ? 'video' : 'subtitle',
            size: Number(file.size) || 0,
            lastModified: Number(file.lastModified) || 0
        }
    }

    async function scanLocalSyncDirectory(handle) {
        if (!handle || typeof handle.entries !== 'function') throw new Error('本地目录句柄不可用，请重新选择目录')
        const records = []
        const visit = async (directory, prefix) => {
            for await (const [name, entry] of directory.entries()) {
                const relativePath = prefix ? prefix + '/' + name : name
                if (entry.kind === 'directory') {
                    await visit(entry, relativePath)
                    continue
                }
                if (entry.kind !== 'file' || !entry.getFile) continue
                const record = extractLocalSyncFile(await entry.getFile(), entry, relativePath)
                if (record) records.push(record)
            }
        }
        await visit(handle, '')
        records.sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name))
        return records
    }

    async function scanLocalSyncDirectories(entries) {
        const directories = Array.isArray(entries) ? entries : []
        const allRecords = []
        for (let index = 0; index < directories.length; index += 1) {
            const entry = directories[index]
            const handle = entry && entry.handle ? entry.handle : entry
            const directoryName = String(entry && entry.name || handle && handle.name || '本地目录').trim() || '本地目录'
            if (!await hasLocalSyncPermission(handle, true)) throw new Error('目录“' + directoryName + '”未获得读取权限')
            const records = await scanLocalSyncDirectory(handle)
            records.forEach(record => {
                record.sourceIndex = index
                record.sourceName = directoryName
                record.sourceDirectoryHandle = handle
                record.sourceNames = [directoryName]
                allRecords.push(record)
            })
        }
        const byName = new Map()
        allRecords.forEach(record => {
            const key = get115FileNameKey(record.name)
            if (!byName.has(key)) byName.set(key, [])
            byName.get(key).push(record)
        })
        byName.forEach(group => {
            const highestPriorityIndex = Math.min(...group.map(record => Number(record.sourceIndex) || 0))
            const sourceNames = Array.from(new Set(group.map(record => record.sourceName).filter(Boolean)))
            group.forEach(record => {
                record.sourceNames = sourceNames
                record.isPriorityDuplicate = group.length > 1 && record.sourceIndex === highestPriorityIndex
                record.preferSubtitle = record.kind === 'subtitle' && record.isPriorityDuplicate
            })
        })
        return allRecords.sort((a, b) => a.code.localeCompare(b.code)
            || a.name.localeCompare(b.name)
            || (Number(a.sourceIndex) || 0) - (Number(b.sourceIndex) || 0)
            || String(a.relativePath || '').localeCompare(String(b.relativePath || '')))
    }

    function getLocalSyncTargetCid() {
        try {
            const value = typeof GM_getValue === 'function'
                ? GM_getValue(LOCAL_SYNC_TARGET_CID_KEY, '')
                : localStorage.getItem(LOCAL_SYNC_TARGET_CID_KEY) || ''
            const cid = String(value || '').trim()
            return /^\d+$/.test(cid) && cid !== '0' ? cid : ''
        } catch (error) { return '' }
    }

    function saveLocalSyncTargetCid(value) {
        const cid = String(value || '').trim()
        if (cid && (!/^\d+$/.test(cid) || cid === '0')) return false
        try {
            if (typeof GM_setValue === 'function') GM_setValue(LOCAL_SYNC_TARGET_CID_KEY, cid)
            else localStorage.setItem(LOCAL_SYNC_TARGET_CID_KEY, cid)
            return true
        } catch (error) { return false }
    }

    function readLocalSyncSetting(key, fallback) {
        try {
            const value = typeof GM_getValue === 'function'
                ? GM_getValue(key, fallback)
                : localStorage.getItem(key)
            return value === null || value === undefined ? fallback : value
        } catch (error) { return fallback }
    }

    function writeLocalSyncSetting(key, value) {
        try {
            if (typeof GM_setValue === 'function') GM_setValue(key, value)
            else localStorage.setItem(key, String(value))
            return true
        } catch (error) { return false }
    }

    function getLocalSyncBooleanSetting(key, fallback) {
        const value = readLocalSyncSetting(key, fallback)
        if (typeof value === 'boolean') return value
        return /^(?:1|true|yes)$/i.test(String(value || ''))
    }

    function getLocalSyncRecordKey(record) {
        if (!record) return ''
        return [record.sourceName || '', record.relativePath || record.name || '', record.name || '']
            .map(value => get115FileNameKey(value))
            .join('|')
    }

    function serializeLocalSyncRecord(source) {
        const record = source || {}
        return {
            fileHandle: record.fileHandle || null,
            sourceDirectoryHandle: record.sourceDirectoryHandle || null,
            name: String(record.name || ''),
            relativePath: String(record.relativePath || record.name || ''),
            sourceName: String(record.sourceName || ''),
            sourceIndex: Number.isInteger(record.sourceIndex) ? record.sourceIndex : 0,
            sourceNames: Array.isArray(record.sourceNames) ? record.sourceNames.slice() : [],
            isPriorityDuplicate: Boolean(record.isPriorityDuplicate),
            preferSubtitle: Boolean(record.preferSubtitle),
            code: String(record.code || ''),
            kind: String(record.kind || ''),
            size: Number(record.size) || 0,
            lastModified: Number(record.lastModified) || 0
        }
    }

    function serializeLocalSyncTaskItem(item) {
        const source = item && item.record || {}
        const record = serializeLocalSyncRecord(source)
        return {
            key: getLocalSyncRecordKey(record),
            record: record,
            status: String(item && item.status || 'pending'),
            selected: item ? item.selected !== false : true,
            replaceExisting: Boolean(item && item.replaceExisting),
            exists: Boolean(item && (item.exists || item.status === 'exists' || item.status === 'synced')),
            remote: item && item.remote ? {
                name: item.remote.name,
                fileId: item.remote.fileId,
                parentCid: item.remote.parentCid,
                sizeBytes: item.remote.sizeBytes,
                sizeBytesExact: item.remote.sizeBytesExact,
                sizeBytesKnown: item.remote.sizeBytesKnown,
                sha1: item.remote.sha1,
                pickCode: item.remote.pickCode,
                isVideo: item.remote.isVideo,
                isFolder: item.remote.isFolder
            } : null,
            folderCid: String(item && item.folderCid || ''),
            uploadName: String(item && item.uploadName || ''),
            nativeEmptyFile: item && item.nativeEmptyFile || null,
            repairFolderCid: String(item && item.repairFolderCid || ''),
            error: String(item && item.error || '')
        }
    }

    function createLocalSyncTask(items, targetCid) {
        const now = Date.now()
        return {
            version: LOCAL_SYNC_TASK_VERSION,
            status: 'running',
            targetCid: String(targetCid || ''),
            createdAt: now,
            updatedAt: now,
            items: (Array.isArray(items) ? items : []).map(serializeLocalSyncTaskItem)
        }
    }

    function restoreLocalSyncTask(task) {
        const rawItems = task && Array.isArray(task.items) ? task.items : []
        return rawItems.map(saved => {
            const record = Object.assign({}, saved && saved.record || {})
            const needsRepair = is115ZeroByteVideo(record, saved && saved.remote)
            const status = needsRepair ? 'replace' : saved && saved.status === 'syncing' ? 'pending' : String(saved && saved.status || 'pending')
            return {
                record: record,
                status: status,
                selected: !saved || saved.selected !== false,
                replaceExisting: needsRepair || Boolean(saved && saved.replaceExisting),
                exists: !needsRepair && Boolean(saved && (saved.exists || status === 'exists' || status === 'synced')),
                remote: saved && saved.remote || null,
                folderCid: String(saved && saved.folderCid || ''),
                uploadName: String(saved && saved.uploadName || ''),
                nativeEmptyFile: saved && saved.nativeEmptyFile || null,
                repairFolderCid: String(saved && saved.repairFolderCid || ''),
                error: String(saved && saved.error || '')
            }
        })
    }

    function createLocalSyncScan(records, matches) {
        return {
            version: LOCAL_SYNC_TASK_VERSION,
            updatedAt: Date.now(),
            records: (Array.isArray(records) ? records : []).map(serializeLocalSyncRecord),
            matches: (Array.isArray(matches) ? matches : []).map(serializeLocalSyncTaskItem)
        }
    }

    function restoreLocalSyncScan(scan) {
        const records = (scan && Array.isArray(scan.records) ? scan.records : [])
            .map(record => Object.assign({}, record))
        const matches = restoreLocalSyncTask({ items: scan && Array.isArray(scan.matches) ? scan.matches : [] })
        return { records: records, matches: matches }
    }

    async function getLocalSyncFileHandleByPath(directoryHandle, relativePath) {
        const parts = String(relativePath || '').split(/[\\/]+/).filter(Boolean)
        if (!directoryHandle || !parts.length) throw new Error('本地同步任务缺少文件路径')
        let current = directoryHandle
        for (const part of parts.slice(0, -1)) current = await current.getDirectoryHandle(part)
        return await current.getFileHandle(parts[parts.length - 1])
    }

    async function hydrateLocalSyncTask(task, directories, requestPermission) {
        const restored = restoreLocalSyncTask(task)
        for (const item of restored) {
            let fileHandle = item.record.fileHandle
            let file = null
            try {
                if (fileHandle && await hasLocalSyncPermission(fileHandle, Boolean(requestPermission))) file = await fileHandle.getFile()
            } catch (error) {}
            if (!file) {
                const entry = Array.isArray(directories) ? directories[item.record.sourceIndex] : null
                const entryHandle = entry && entry.handle ? entry.handle : entry
                const directoryHandle = item.record.sourceDirectoryHandle || (
                    entryHandle && (!item.record.sourceName || String(entryHandle.name || '') === String(item.record.sourceName))
                        ? entryHandle
                        : null
                )
                try {
                    if (directoryHandle && await hasLocalSyncPermission(directoryHandle, Boolean(requestPermission))) {
                        fileHandle = await getLocalSyncFileHandleByPath(directoryHandle, item.record.relativePath)
                        file = await fileHandle.getFile()
                        const expectedName = String(item.record.name || '')
                        const expectedSize = Number(item.record.size) || 0
                        const expectedModified = Number(item.record.lastModified) || 0
                        if (expectedName && file.name !== expectedName) throw new Error('本地文件名已变化')
                        if (expectedSize && Number(file.size) !== expectedSize) throw new Error('本地文件大小已变化')
                        if (expectedModified && Number(file.lastModified) !== expectedModified) throw new Error('本地文件修改时间已变化')
                    }
                } catch (error) {}
            }
            if (!file || !fileHandle) {
                item.status = 'failed'
                item.localFileUnavailable = true
                item.error = '刷新后无法读取本地文件，请重新授权目录并刷新同步状态'
                continue
            }
            item.localFileUnavailable = false
            item.record.fileHandle = fileHandle
            item.record.file = file
            item.record.size = Number(file.size) || item.record.size || 0
            item.record.lastModified = Number(file.lastModified) || item.record.lastModified || 0
        }
        return restored
    }

    function loadLocalSyncExclusions() {
        let value = readLocalSyncSetting(LOCAL_SYNC_EXCLUDED_KEY, {})
        if (typeof value === 'string') {
            try { value = JSON.parse(value) } catch (error) { value = {} }
        }
        const result = {}
        if (Array.isArray(value)) {
            value.forEach(entry => {
                if (entry && entry.key) result[String(entry.key)] = entry
            })
            return result
        }
        if (!value || typeof value !== 'object') return result
        Object.keys(value).forEach(key => {
            const entry = value[key]
            result[key] = entry && typeof entry === 'object'
                ? Object.assign({ key: key }, entry)
                : { key: key, name: String(entry || '') }
        })
        return result
    }

    function saveLocalSyncExclusions(exclusions) {
        return writeLocalSyncSetting(LOCAL_SYNC_EXCLUDED_KEY, JSON.stringify(exclusions || {}))
    }

    async function query115LocalSyncRemoteFiles(code) {
        const keys = get115SearchKeywords(code)
        if (!keys.exact) return []
        const exact = await request115CloudSearch(keys.exact)
        if (exact.length || !keys.fallback || keys.fallback === keys.exact) return exact.map(normalize115File)
        return (await request115CloudSearch(keys.fallback)).map(normalize115File)
    }

    function find115LocalSyncRemoteByName(items, name) {
        const key = get115FileNameKey(name)
        return (Array.isArray(items) ? items : []).find(item => !item.isFolder && get115FileNameKey(item.name) === key) || null
    }

    function find115LocalSyncRemoteByRecord(items, record) {
        const list = (Array.isArray(items) ? items : []).filter(item => item && !item.isFolder)
        const expectedKind = record && record.kind
        const matches = list.filter(item =>
            get115FileNameKey(item.name) === get115FileNameKey(record && record.name) &&
            (expectedKind === 'video' ? item.isVideo : !item.isVideo)
        )
        return matches.find(item => !is115ZeroByteVideo(record, item)) || matches[0] || null
    }

    function is115ZeroByteVideo(record, remote) {
        return Boolean(record && record.kind === 'video' && remote && !remote.isFolder &&
            (remote.sizeBytesExact || remote.sizeBytesKnown) && remote.sizeBytes === 0)
    }

    function find115LocalSyncScopedRemoteByRecord(items, record, records, code) {
        const videoFolderCid = record.kind === 'subtitle' ? find115LocalSyncVideoFolder(items, records, code) : ''
        const candidates = videoFolderCid ? items.filter(item => item && String(item.parentCid || '') === videoFolderCid) : items
        return find115LocalSyncRemoteByRecord(candidates, record)
    }

    async function shouldReplace115LocalSubtitle(record, remote, file = record.file) {
        if (record.kind !== 'subtitle' || !record.preferSubtitle || !remote) return false
        if (/^[a-f0-9]{40}$/.test(remote.sha1 || '') && file && globalThis.crypto?.subtle) {
            const digest = await globalThis.crypto.subtle.digest('SHA-1', await file.arrayBuffer())
            const localSha1 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
            return localSha1 !== remote.sha1
        }
        const localSize = Number(file?.size ?? record.size)
        return localSize > 0 && remote.sizeBytes > 0 && remote.sizeBytesExact && localSize !== remote.sizeBytes
    }

    function getLocalSyncFolderName(records, code, remoteItems) {
        let videos = (Array.isArray(records) ? records : [])
            .filter(record => record && record.kind === 'video')
        if (!videos.length) {
            videos = (Array.isArray(remoteItems) ? remoteItems : []).filter(item =>
                item && !item.isFolder && item.isVideo && extractLocalSyncCodeFromName(item.name) === String(code || '')
            )
        }
        const names = videos
            .map(record => String(record.name || '').replace(/\.[^.]+$/, '').trim())
            .filter(Boolean)
            .map(name => name.replace(/\s+[-_]?\s*\d{1,3}$/, '').trim())
            .filter(Boolean)
        names.sort((a, b) => a.length - b.length || a.localeCompare(b))
        return names[0] || String(code || '').trim()
    }

    function find115LocalSyncVideoFolder(items, records, code) {
        const remoteVideos = (Array.isArray(items) ? items : []).filter(item =>
            item && !item.isFolder && item.isVideo &&
            extractLocalSyncCodeFromName(item.name) === String(code || '') &&
            /^\d+$/.test(String(item.parentCid || '')) && String(item.parentCid) !== '0'
        )
        if (!remoteVideos.length) return ''
        const localVideos = (Array.isArray(records) ? records : []).filter(record => record && record.kind === 'video')
        const exact = remoteVideos.find(remote => localVideos.some(local =>
            get115FileNameKey(local.name) === get115FileNameKey(remote.name)
        ))
        if (exact) return String(exact.parentCid)
        const counts = new Map()
        remoteVideos.forEach(item => counts.set(String(item.parentCid), (counts.get(String(item.parentCid)) || 0) + 1))
        return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0]
    }

    async function find115LocalSyncMatches(records, onProgress, targetCid) {
        const byCode = new Map()
        ;(records || []).forEach(record => {
            if (!byCode.has(record.code)) byCode.set(record.code, [])
            byCode.get(record.code).push(record)
        })
        const matches = []
        const folderReads = new Map()
        const readFolder = cid => {
            if (!folderReads.has(cid)) folderReads.set(cid, request115FolderChildren(cid))
            return folderReads.get(cid)
        }
        let completed = 0
        for (const [code, group] of byCode.entries()) {
            let remoteItems = []
            let remoteError = null
            try { remoteItems = await query115LocalSyncRemoteFiles(code) } catch (error) { remoteError = error }
            const found = group.map(record => find115LocalSyncScopedRemoteByRecord(remoteItems, record, group, code))
            let folderItems = []
            let folderError = null
            if (!remoteError && group.some((record, index) => !found[index] || record.preferSubtitle || is115ZeroByteVideo(record, found[index]))) {
                try {
                    const folderCid = await resolve115LocalSyncFolder(code, group, remoteItems, targetCid, { lookupOnly: true, readFolder })
                    if (folderCid) folderItems = await readFolder(folderCid)
                } catch (error) { folderError = error }
            }
            for (const [index, record] of group.entries()) {
                const remote = find115LocalSyncRemoteByRecord(folderItems, record) || found[index]
                let checkError = remoteError || (!remote && folderError)
                let replaceExisting = false
                try { replaceExisting = is115ZeroByteVideo(record, remote) || await shouldReplace115LocalSubtitle(record, remote) } catch (error) { checkError = error }
                matches.push({
                    record: record,
                    remote: remote,
                    exists: Boolean(remote) && !replaceExisting && !checkError,
                    replaceExisting: replaceExisting,
                    status: checkError ? 'check-error' : replaceExisting ? 'replace' : remote ? 'exists' : 'pending',
                    error: checkError ? (checkError.message || '115 查询失败') : is115ZeroByteVideo(record, remote) ? '115视频为0字节，请同步补传' : ''
                })
            }
            completed += 1
            if (typeof onProgress === 'function') onProgress(completed, byCode.size, code, remoteError || folderError)
        }
        return matches.sort((a, b) => a.record.code.localeCompare(b.record.code) || a.record.name.localeCompare(b.record.name))
    }

    async function request115FolderChildren(parentCid) {
        const params = new URLSearchParams({
            aid: '1', cid: String(parentCid || '0'), o: 'file_name', asc: '1', offset: '0', show_dir: '1',
            limit: '1150', format: 'json', natsort: '1', fc_mix: '0'
        })
        const items = []
        const seenPages = new Set()
        let offset = 0
        while (true) {
            params.set('offset', String(offset))
            const payload = await request115JsonWithPageFallback('GET', 'https://webapi.115.com/files?' + params.toString())
            const page = get115ListFromPayload(payload)
            if (page.length) {
                const pageKey = JSON.stringify([page[0], page[page.length - 1]])
                if (seenPages.has(pageKey)) throw new Error('115目录分页重复，请稍后重新检查，当前结果可能不完整')
                seenPages.add(pageKey)
            }
            items.push(...page.map(normalize115File))
            offset += page.length
            const total = Number(payload.count ?? payload.data?.count)
            if (!page.length || Number.isFinite(total) && offset >= total || !Number.isFinite(total) && page.length < 1150) break
        }
        return items
    }

    async function scan115ZeroByteVideos(parentCid, onProgress, signal) {
        const queue = [{ cid: String(parentCid), path: '' }]
        const visited = new Set()
        const found = []
        for (let index = 0; index < queue.length; index += 1) {
            if (signal?.aborted) throw new DOMException('检查已停止', 'AbortError')
            const folder = queue[index]
            if (visited.has(folder.cid)) continue
            visited.add(folder.cid)
            const items = await request115FolderChildren(folder.cid)
            if (signal?.aborted) throw new DOMException('检查已停止', 'AbortError')
            for (const item of items) {
                if (item.isFolder && item.folderCid) queue.push({ cid: item.folderCid, path: folder.path + '/' + item.name })
                else if (item.isVideo && is115ZeroByteVideo({ kind: 'video' }, item)) {
                    found.push({ ...item, parentCid: folder.cid, path: folder.path || '/' })
                }
            }
            if (typeof onProgress === 'function') onProgress(found.slice(), visited.size, queue.length)
        }
        return found
    }

    async function recycle115ZeroByteVideo(item) {
        if (!item?.fileId || !/^\d+$/.test(String(item.parentCid))) throw new Error('缺少115文件ID或所在目录，无法处理')
        const current = (await request115FolderChildren(item.parentCid)).find(file => String(file.fileId) === String(item.fileId))
        if (!current) return
        if (!current.isVideo || !is115ZeroByteVideo({ kind: 'video' }, current)) throw new Error('该文件已变为非空或类型已变化，请重新检查')
        if (!current.sizeBytesExact) throw new Error('115尚未返回精确的0字节大小，请稍后重新检查')
        await delete115LocalSyncFile(current, item.parentCid)
    }

    function create115ZeroByteSection(state, repair) {
        const section = document.createElement('details')
        const title = document.createElement('summary')
        title.textContent = '网盘0KB视频检查'
        const scope = document.createElement('input')
        scope.className = 'missav-115-local-input'
        scope.placeholder = '目录CID，留空检查当前目录及子目录'
        const scan = document.createElement('button')
        scan.textContent = '检查0KB视频'
        const stop = document.createElement('button')
        stop.textContent = '停止检查'; stop.disabled = true
        const recycle = document.createElement('button')
        recycle.textContent = '选中项移入回收站'
        const message = document.createElement('div')
        const list = document.createElement('div')
        let rows = []
        let limit = 10
        let controller = null
        const selected = new Set()
        const key = item => item.parentCid + ':' + item.fileId
        const render = () => {
            list.replaceChildren()
            for (const item of rows.slice(0, limit)) {
                const row = document.createElement('div')
                row.className = 'missav-115-local-row'
                const check = document.createElement('input')
                check.type = 'checkbox'; check.checked = selected.has(key(item))
                check.addEventListener('change', () => check.checked ? selected.add(key(item)) : selected.delete(key(item)))
                const name = document.createElement('span')
                name.textContent = item.name + ' · 0 B'
                name.title = item.path + '/' + item.name
                name.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
                const folder = document.createElement('button')
                folder.textContent = '文件夹'
                folder.addEventListener('click', () => window.open('https://115.com/?cid=' + encodeURIComponent(item.parentCid) + '&offset=0&tab=&mode=wangpan', '_blank'))
                const upload = document.createElement('button')
                upload.textContent = '补传'
                upload.disabled = state.syncing
                upload.addEventListener('click', () => { if (!state.syncing) repair(item) })
                row.append(check, name, folder, upload)
                list.appendChild(row)
            }
            if (rows.length > limit) {
                const more = document.createElement('button')
                more.textContent = '加载更多（' + (rows.length - limit) + '）'
                more.addEventListener('click', () => { limit += 10; render() })
                list.appendChild(more)
            }
        }
        scan.addEventListener('click', async () => {
            if (state.syncing) { message.textContent = '请先完成或停止同步，再检查网盘空文件'; return }
            const cid = scope.value.trim() || get115CurrentFolderCid()
            if (!/^\d+$/.test(String(cid))) { message.textContent = '请填写有效目录CID，或先打开需要检查的网盘目录'; return }
            controller = new AbortController()
            scan.disabled = true; stop.disabled = false; recycle.disabled = true
            rows = []; selected.clear(); limit = 10; render()
            try {
                rows = await scan115ZeroByteVideos(cid, (found, done, total) => {
                    rows = found; render()
                    message.textContent = '已检查 ' + done + '/' + total + ' 个目录，找到 ' + rows.length + ' 个0KB视频'
                }, controller.signal)
                message.textContent = '检查完成：' + rows.length + ' 个0KB视频。补传需要本地源文件；可勾选空文件移入回收站。'
            } catch (error) { message.textContent = error.message + '；已列出的结果保留，可重新检查' }
            finally { controller = null; scan.disabled = false; stop.disabled = true; recycle.disabled = false; render() }
        })
        stop.addEventListener('click', () => controller?.abort())
        recycle.addEventListener('click', async () => {
            if (state.syncing || controller) { message.textContent = '请先完成或停止同步和检查，再处理空文件'; return }
            const items = rows.filter(item => selected.has(key(item)))
            if (!items.length) { message.textContent = '请先勾选需要处理的0KB视频'; return }
            if (!window.confirm('将选中的 ' + items.length + ' 个0KB视频移入115回收站？\n' + items.slice(0, 8).map(item => item.name).join('\n'))) return
            recycle.disabled = true; scan.disabled = true
            let completed = 0
            const failures = []
            try {
                for (const item of items) {
                    try {
                        await recycle115ZeroByteVideo(item)
                        completed += 1; selected.delete(key(item))
                        rows = rows.filter(row => key(row) !== key(item))
                    } catch (error) { failures.push(item.name + '：' + error.message) }
                    render()
                }
                message.textContent = '已处理 ' + completed + ' 个空文件' + (failures.length ? '；' + failures.join('；') : '')
                state.remoteChanged = true
                notifyLocalSyncChanged()
            } finally { recycle.disabled = false; scan.disabled = false }
        })
        section.append(title, scope, scan, stop, recycle, message, list)
        return section
    }

    function get115NativeUploadEntry() {
        const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window
        const candidates = [page]
        const visited = new Set()
        let legacyEntry = null
        // 115文件列表可能在子页面；原生插件与旧版网页包装器不一定在同一个窗口。
        for (let index = 0; index < candidates.length && index < 32; index += 1) {
            const candidate = candidates[index]
            if (!candidate || visited.has(candidate)) continue
            visited.add(candidate)
            try {
                const client = candidate.uploadInterface || candidate.Core?.Update115
                if (typeof client?.uploadBySelecting === 'function') {
                    return {
                        Open(cid, group, name) {
                            const config = encodeURI(JSON.stringify({
                                type: 2, cid: String(cid), cname: String(name || ''), gid: '1', group_id: ''
                            }))
                            return client.uploadBySelecting(config)
                        }
                    }
                }
            } catch (error) {}
            try {
                if (!legacyEntry && typeof candidate.Core?.Upload?.Open === 'function') legacyEntry = candidate.Core.Upload
            } catch (error) {}
            try {
                if (candidate.top && !visited.has(candidate.top) && candidates.length < 32) candidates.push(candidate.top)
                if (candidate.parent && !visited.has(candidate.parent) && candidates.length < 32) candidates.push(candidate.parent)
            } catch (error) {}
            try {
                for (let frame = 0; frame < candidate.frames.length && candidates.length < 32; frame += 1) {
                    const child = candidate.frames[frame]
                    if (!visited.has(child)) candidates.push(child)
                }
            } catch (error) {}
        }
        if (legacyEntry) return legacyEntry
        throw new Error('未发现115浏览器上传接口 uploadInterface.uploadBySelecting 或旧版网页上传入口；已检查当前页、父级及可访问子页面。请打开115浏览器的网盘文件列表，或选择面板中的“脚本上传”')
    }

    async function get115WebUploadContext(signal) {
        if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
        const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window
        const candidates = [page]
        const visited = new Set()
        let loaderPage = null
        for (let index = 0; index < candidates.length && index < 32; index += 1) {
            const candidate = candidates[index]
            if (!candidate || visited.has(candidate)) continue
            visited.add(candidate)
            try {
                const factory = candidate.oofUtil?.ossUpload || candidate.ajaxOssUpload
                if (typeof factory === 'function' && typeof factory.prototype.getPlupload === 'function') return { page: candidate, factory }
                if (!loaderPage && candidate.oofUtil && candidate.jQuery && candidate.document?.documentElement) loaderPage = candidate
                if (candidate.top && !visited.has(candidate.top) && candidates.length < 32) candidates.push(candidate.top)
                for (let frame = 0; frame < candidate.frames.length && candidates.length < 32; frame += 1) candidates.push(candidate.frames[frame])
            } catch (error) {}
        }
        if (!loaderPage) throw new Error('115网页上传组件尚未就绪，请在网盘文件列表中重试')
        if (!localSyncWebLibraries.has(loaderPage)) {
            const loading = new Promise((resolve, reject) => {
                const script = loaderPage.document.createElement('script')
                let settled = false
                const timer = setTimeout(() => finish(new Error('加载115网页上传组件超时')), 30000)
                const finish = error => {
                    if (settled) return
                    settled = true
                    clearTimeout(timer)
                    script.onload = script.onerror = null
                    script.remove()
                    const factory = loaderPage.oofUtil?.ossUpload || loaderPage.ajaxOssUpload
                    if (error) reject(error)
                    else if (typeof factory === 'function' && typeof factory.prototype.getPlupload === 'function') resolve({ page: loaderPage, factory })
                    else reject(new Error('115网页上传组件没有返回文件上传接口'))
                }
                script.src = 'https://cdnassets.115.com/ajax/ossUpload.js'
                script.onload = () => finish()
                script.onerror = () => finish(new Error('115网页上传组件加载失败'))
                try { loaderPage.document.documentElement.appendChild(script) } catch (error) { finish(error) }
            })
            localSyncWebLibraries.set(loaderPage, loading)
            loading.catch(() => localSyncWebLibraries.delete(loaderPage))
        }
        const loading = localSyncWebLibraries.get(loaderPage)
        if (!signal) return loading
        return new Promise((resolve, reject) => {
            const abort = () => reject(new DOMException('同步已停止', 'AbortError'))
            signal.addEventListener('abort', abort, { once: true })
            loading.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
        })
    }

    async function upload115WebFile(file, folderCid, onProgress, signal) {
        if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
        const context = await get115WebUploadContext(signal)
        if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
        return new Promise((resolve, reject) => {
            let uploader = null
            let settled = false
            let lastProgress = 0
            const dispose = instance => {
                try { instance?.stop() } catch (error) {}
                try { instance?.destroy() } catch (error) {}
                try {
                    if (instance?.div && /^#div_[\w]+$/.test(instance.div)) context.page.document.querySelector(instance.div)?.remove()
                } catch (error) {}
            }
            const finish = (error, payload) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                signal?.removeEventListener('abort', abort)
                dispose(uploader)
                if (error) reject(error)
                else resolve(payload)
            }
            const abort = () => finish(new DOMException('同步已停止', 'AbortError'))
            const timer = setTimeout(() => finish(new Error('115网页文件上传超时，任务已停止，可重试')), LOCAL_SYNC_UPLOAD_TIMEOUT)
            signal?.addEventListener('abort', abort, { once: true })
            try {
                const uid = String(context.page.USER_ID || '')
                const api = new context.factory({ params: () => ({
                    userid: /^\d+$/.test(uid) ? uid : '', filename: file.name,
                    filesize: String(file.size), target: 'U_1_' + String(folderCid)
                }) })
                api.getPlupload(instance => {
                    uploader = instance
                    if (settled || signal?.aborted) { dispose(instance); abort(); return }
                    try { instance.addFile([file]); instance.start() } catch (error) { finish(error) }
                }, {
                    params: () => ({ userid: /^\d+$/.test(uid) ? uid : '', filename: file.name, filesize: String(file.size), target: 'U_1_' + String(folderCid) }),
                    changeProgress: progress => {
                        const now = Date.now()
                        if (settled || progress < 1 && now - lastProgress < 250) return
                        lastProgress = now
                        if (typeof onProgress === 'function') onProgress({ loaded: Math.round(Math.max(0, Math.min(1, progress)) * file.size), total: file.size })
                    },
                    uploadSuccess: (original, payload) => {
                        if (payload?.state === false || payload?.state === 0) finish(new Error(payload.message || payload.error || '115回调报告上传失败'))
                        else finish(null, payload)
                    },
                    uploadError: (original, error) => finish(new Error(error?.result?.message || error?.message || '115网页上传失败'))
                })
            } catch (error) { finish(error) }
        })
    }

    async function upload115NativeVideo(result, folderCid, file, onCheck, signal, onCheckpoint) {
        const uploader = get115NativeUploadEntry()
        if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
        if (result.nativeEmptyFile) {
            await recycle115ZeroByteVideo(result.nativeEmptyFile)
            result.nativeEmptyFile = null
            if (typeof onCheckpoint === 'function') await onCheckpoint()
        }
        const original = await find115FileInFolder(folderCid, result.record.name)
        if (original && !is115ZeroByteVideo(result.record, original)) return original
        if (original) {
            if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
            await recycle115ZeroByteVideo({ ...original, parentCid: String(folderCid) })
        }
        if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
        uploader.Open(String(folderCid), false, '')
        if (typeof onCheck === 'function') onCheck(0, new Error('115原生上传已打开，请选择 ' + result.record.name + '；在115上传任务中管理暂停或取消'))
        return waitFor115FileInFolder(folderCid, result.record.name, onCheck, { signal, expectedSize: file.size })
    }

    async function find115FolderByName(parentCid, folderName) {
        const items = await request115FolderChildren(parentCid)
        return items.find(item => item.isFolder && get115FileNameKey(item.name) === get115FileNameKey(folderName)) || null
    }

    async function find115TopLevelCloudDownloadFolder(cid, readFolder = request115FolderChildren) {
        const rootItems = await readFolder('0')
        return rootItems.find(item => item && item.isFolder && (!cid || String(item.folderCid) === String(cid)) &&
            get115FileNameKey(item.name) === get115FileNameKey('云下载')) || null
    }

    function find115SubtitleFolderFromNormalizedResults(items, folderName) {
        const normalizeName = value => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase()
        const expectedName = normalizeName(folderName)
        const list = Array.isArray(items) ? items : []
        const direct = list.find(item => item && item.isFolder && item.folderCid && normalizeName(item.name) === expectedName)
        if (direct) return direct

        const code = String(folderName || '').trim().match(/^([A-Za-z]{2,10})[-_ ]?(\d{1,8})$/)
        if (!code) return null
        const prefix = code[1].toUpperCase()
        const number = String(Number(code[2]))
        const videoPattern = new RegExp('(?:^|[^A-Z0-9])' + prefix + '[-_ ]?0*' + number + '(?!\\d)', 'i')
        const video = list.find(item => item && !item.isFolder && item.isVideo &&
            /^\d+$/.test(String(item.parentCid || '')) && String(item.parentCid) !== '0' &&
            videoPattern.test(String(item.name || '')))
        return video
            ? { name: String(folderName || '').trim(), folderCid: String(video.parentCid), fromVideo: true }
            : null
    }

    async function ensure115LocalSyncFolder(parentCid, folderName) {
        if (!/^\d+$/.test(String(parentCid || '')) || String(parentCid) === '0') {
            throw new Error('禁止在115根目录创建番号文件夹，请选择“云下载”目录')
        }
        if (!await find115TopLevelCloudDownloadFolder(parentCid)) {
            throw new Error('只能在115根目录下的“云下载”文件夹中创建番号文件夹')
        }
        const existing = await find115FolderByName(parentCid, folderName)
        if (existing && existing.folderCid) return existing.folderCid
        const body = new URLSearchParams({ pid: String(parentCid || '0'), cname: folderName }).toString()
        try {
            const payload = await request115JsonWithPageFallback('POST', 'https://webapi.115.com/files/add', body)
            const cid = get115FolderCidFromPayload(payload)
            if (cid) return cid
        } catch (error) {
            const text = JSON.stringify(error && (error.response || error.message || error))
            if (!/已存在|20004|already/i.test(text)) throw error
        }
        const afterCreate = await find115FolderByName(parentCid, folderName)
        if (afterCreate && afterCreate.folderCid) return afterCreate.folderCid
        throw new Error('无法找到或创建 115 文件夹：' + folderName)
    }

    async function resolve115LocalSyncFolder(code, records, remoteItems, targetCid, { lookupOnly = false, readFolder = request115FolderChildren } = {}) {
        const existingVideoCid = find115LocalSyncVideoFolder(remoteItems, records, code)
        const parentCid = existingVideoCid || String(targetCid || '').trim()
        if (parentCid && (!/^\d+$/.test(parentCid) || parentCid === '0')) {
            throw new Error('目标CID不能是115根目录；请选择“云下载”或其他已有目录')
        }

        const targetFolder = await find115TopLevelCloudDownloadFolder(parentCid, readFolder)
        if (existingVideoCid && !targetFolder) return existingVideoCid
        if (targetFolder) {
            const cloudItems = await readFolder(String(targetFolder.folderCid))
            const folderName = getLocalSyncFolderName(records, code, remoteItems)
            const sameNumberFolders = cloudItems.filter(item => item && item.isFolder &&
                extractLocalSyncCodeFromName(item.name) === String(code || '')
            )
            const existing = sameNumberFolders.find(item => get115FileNameKey(item.name) === get115FileNameKey(folderName))
            if (existing && existing.folderCid) return String(existing.folderCid)
            if (sameNumberFolders.length === 1 && sameNumberFolders[0].folderCid) return String(sameNumberFolders[0].folderCid)
            if (sameNumberFolders.length > 1) throw new Error('“云下载”下有多个同番号文件夹，请先在目标CID中选择正确的已有文件夹')
            if (lookupOnly) return ''
            return ensure115LocalSyncFolder(targetFolder.folderCid, folderName)
        }

        if (!parentCid && !lookupOnly) throw new Error('没有找到115根目录下的“云下载”文件夹，请选择其他已有目录CID')
        if (!lookupOnly) await readFolder(parentCid)
        return parentCid
    }

    function get115UploadInitData(payload) {
        const data = payload && payload.data && !Array.isArray(payload.data) ? payload.data : payload
        if (!data) throw new Error('115 上传接口没有返回数据')
        // 115旧网页通道命中秒传时不会返回host/object，此时应直接等待目标目录出现文件。
        if (!data.host && (Number(data.status) === 2 || Number(data.statuscode) === 0)) {
            return Object.assign({}, data, { instant: true })
        }
        if (!data.host || !data.object || !data.policy || !data.accessid || !data.signature) {
            throw new Error(data.error_msg || data.error || data.message || '115 上传接口未返回完整的上传参数')
        }
        return data
    }

    async function init115LocalSyncUpload(file, folderCid) {
        const body = new URLSearchParams({
            userid: '', filename: file.name, filesize: String(file.size || 0), target: 'U_1_' + String(folderCid), path: ''
        }).toString()
        const payload = await request115JsonWithRetry('POST', 'https://uplb.115.com/3.0/sampleinitupload.php', body, 30000, 2)
        return get115UploadInitData(payload)
    }

    function uploadLocalSyncToOss(file, uploadInfo, onProgress, signal) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('脚本没有 GM_xmlhttpRequest 权限，无法上传本地文件'))
                return
            }
            if (signal && signal.aborted) {
                reject(new DOMException('同步已停止', 'AbortError'))
                return
            }
            const form = new FormData()
            form.append('name', file.name)
            form.append('key', uploadInfo.object)
            form.append('policy', uploadInfo.policy)
            form.append('OSSAccessKeyId', uploadInfo.accessid)
            form.append('success_action_status', '200')
            form.append('callback', uploadInfo.callback || '')
            form.append('signature', uploadInfo.signature)
            form.append('file', file, file.name)
            let request = null
            let settled = false
            const abortRequest = () => {
                try { request && request.abort() } catch (error) {}
                rejectOnce(new DOMException('同步已停止', 'AbortError'))
            }
            const cleanup = () => signal && signal.removeEventListener('abort', abortRequest)
            const resolveOnce = value => {
                if (settled) return
                settled = true
                cleanup()
                resolve(value)
            }
            const rejectOnce = error => {
                if (settled) return
                settled = true
                cleanup()
                reject(error)
            }
            signal && signal.addEventListener('abort', abortRequest, { once: true })
            request = GM_xmlhttpRequest({
                method: 'POST', url: uploadInfo.host, data: form, anonymous: true, timeout: LOCAL_SYNC_UPLOAD_TIMEOUT,
                onprogress: event => { if (typeof onProgress === 'function') onProgress(event) },
                onload: response => {
                    if (Number(response.status) < 200 || Number(response.status) >= 300) {
                        const error = new Error('对象存储上传失败（HTTP ' + response.status + '）')
                        error.status = Number(response.status) || 0
                        rejectOnce(error)
                        return
                    }
                    let payload = null
                    try { payload = JSON.parse(response.responseText || '{}') } catch (error) {}
                    if (payload && payload.state === false) {
                        const error = new Error(payload.error_msg || payload.message || '115 回调报告上传失败')
                        error.status = Number(response.status) || 0
                        rejectOnce(error)
                        return
                    }
                    resolveOnce(response)
                },
                ontimeout: () => rejectOnce(Object.assign(new Error('本地文件上传超时'), { status: 0 })),
                onabort: () => rejectOnce(Object.assign(new Error('本地文件上传已中止'), { status: 0 })),
                onerror: () => rejectOnce(Object.assign(new Error('本地文件上传失败（网络或跨域被拦截）'), { status: 0 }))
            })
        })
    }

    async function find115FileInFolder(parentCid, name) {
        const items = await request115FolderChildren(parentCid)
        return find115LocalSyncRemoteByName(items, name)
    }

    async function waitFor115FileInFolder(parentCid, name, onCheck, options) {
        const config = options || {}
        const intervalMs = Number.isFinite(Number(config.intervalMs))
            ? Math.max(0, Number(config.intervalMs))
            : LOCAL_SYNC_CONFIRM_INTERVAL
        const maxAttempts = Number.isFinite(Number(config.maxAttempts))
            ? Math.max(1, Math.floor(Number(config.maxAttempts)))
            : LOCAL_SYNC_CONFIRM_MAX_ATTEMPTS
        const signal = config.signal
        let zeroChecks = 0
        let lastSizeError = null
        let attempt = 0
        while (attempt < maxAttempts) {
            if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
            attempt += 1
            try {
                const remote = config.expectedFileId
                    ? (await request115FolderChildren(parentCid)).find(item => !item.isFolder && String(item.fileId) === String(config.expectedFileId) && get115FileNameKey(item.name) === get115FileNameKey(name))
                    : await find115FileInFolder(parentCid, name)
                if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                if (remote) {
                    if (!config.expectedSize || remote.sizeBytesExact && remote.sizeBytes === config.expectedSize) return remote
                    const isZero = is115ZeroByteVideo({ kind: 'video' }, remote)
                    zeroChecks = isZero ? zeroChecks + 1 : 0
                    lastSizeError = new Error(isZero ? '115视频仍为0字节' : '115视频大小尚未与本地一致（本地 ' + config.expectedSize + ' 字节，115 ' + (remote.sizeBytesExact ? remote.sizeBytes + ' 字节' : '大小未确认') + '）')
                    if (zeroChecks >= 2) {
                        lastSizeError.code = 'ZERO_BYTE_VIDEO'
                        throw lastSizeError
                    }
                } else zeroChecks = 0
                if (typeof onCheck === 'function') onCheck(attempt, lastSizeError)
            } catch (error) {
                if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                const status = Number(error && error.status) || 0
                const permanentClientError = status >= 400 && status < 500 && status !== 429
                if (error && (error.type === 'auth' || error.code === 'ZERO_BYTE_VIDEO') || permanentClientError) throw error
                if (typeof onCheck === 'function') onCheck(attempt, error)
            }
            if (attempt >= maxAttempts) break
            await new Promise((resolve, reject) => {
                if (signal && signal.aborted) {
                    reject(new DOMException('同步已停止', 'AbortError'))
                    return
                }
                let timer = null
                const abort = () => {
                    if (timer) clearTimeout(timer)
                    signal && signal.removeEventListener('abort', abort)
                    reject(new DOMException('同步已停止', 'AbortError'))
                }
                timer = setTimeout(() => {
                    signal && signal.removeEventListener('abort', abort)
                    resolve()
                }, intervalMs)
                signal && signal.addEventListener('abort', abort, { once: true })
            })
        }
        throw new Error('115入库核对超时：' + name + '；已检查 ' + attempt + ' 次' + (lastSizeError ? '；' + lastSizeError.message : ''))
    }

    function describe115UploadFailure(error, uploadResponse, fileName) {
        const message = error && error.message ? error.message : String(error || '未知错误')
        const status = Number((error && error.status) || (uploadResponse && uploadResponse.status) || 0)
        const suffix = status ? '；最后HTTP状态 ' + status : ''
        return '115未确认文件入库：' + fileName + '。' + message + suffix + '。请以目标文件夹为准，不要按“已提交”判断成功'
    }

    async function delete115LocalSyncFile(item, parentCid) {
        if (!item || !item.fileId) throw new Error('115没有返回旧字幕的文件ID，无法安全替换')
        const body = new URLSearchParams({
            pid: String(parentCid || item.parentCid || '0'),
            'fid[0]': String(item.fileId)
        }).toString()
        await request115JsonWithPageFallback('POST', 'https://webapi.115.com/rb/delete', body)
    }

    async function rename115LocalSyncFile(item, name) {
        if (!item || !item.fileId) throw new Error('115没有返回临时字幕的文件ID，无法完成替换')
        const body = new URLSearchParams([[ 'files_new_name[' + String(item.fileId) + ']', String(name) ]]).toString()
        await request115JsonWithPageFallback('POST', 'https://webapi.115.com/files/batch_rename', body)
    }

    function getLocalSyncUploadName(result) {
        const record = result && result.record || {}
        const extensionIndex = String(record.name || '').lastIndexOf('.')
        const extension = extensionIndex > 0 ? String(record.name).slice(extensionIndex) : ''
        const stem = extensionIndex > 0 ? String(record.name).slice(0, extensionIndex) : String(record.name || '字幕')
        return String(result && result.uploadName || '') || stem + '.syncing-' + Date.now() + extension
    }

    async function uploadLocalSyncFile(result, folderCid, onProgress, replaceRemote, onCheck, options) {
        const signal = options && options.signal
        if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
        const record = result.record
        const file = options?.file || (record.fileHandle?.getFile ? await record.fileHandle.getFile() : record.file)
        if (!file || !file.size) throw new Error('无法读取本地文件：' + record.name)
        if (record.kind === 'video') {
            if (options?.uploadMode === 'native') return upload115NativeVideo(result, folderCid, file, onCheck, signal, options.onCheckpoint)
            return upload115LocalVideo(result, folderCid, file, onProgress, onCheck, signal, options?.onCheckpoint, options?.uploadMode)
        }
        const shouldReplace = Boolean(replaceRemote && record.kind === 'subtitle')
        const tempName = shouldReplace ? getLocalSyncUploadName(result) : record.name
        if (shouldReplace) result.uploadName = tempName
        const existingTemp = shouldReplace ? await find115FileInFolder(folderCid, tempName) : null
        let uploadResponse = existingTemp ? { status: 200, resumed: true } : null
        if (!existingTemp) {
            const uploadFile = shouldReplace
                ? new File([file], tempName, { type: file.type || 'application/octet-stream', lastModified: file.lastModified })
                : file
            if (options?.uploadMode === 'web') uploadResponse = await upload115WebFile(uploadFile, folderCid, onProgress, signal)
            else {
                const uploadInfo = await init115LocalSyncUpload(uploadFile, folderCid)
                uploadResponse = uploadInfo.instant
                    ? { status: 200, instant: true }
                    : await uploadLocalSyncToOss(uploadFile, uploadInfo, onProgress, signal)
            }
        }
        const uploadedName = shouldReplace ? tempName : record.name
        let remote = existingTemp
        try {
            remote = await waitFor115FileInFolder(folderCid, uploadedName, onCheck, { signal: signal })
        } catch (error) {
            throw new Error(describe115UploadFailure(error, uploadResponse, uploadedName))
        }
        if (!remote) throw new Error(describe115UploadFailure(null, uploadResponse, uploadedName))
        if (shouldReplace) {
            await delete115LocalSyncFile(replaceRemote, folderCid)
            await rename115LocalSyncFile(remote, record.name)
            const finalRemote = await waitFor115FileInFolder(folderCid, record.name, onCheck, { signal: signal })
            if (!finalRemote) throw new Error('旧字幕已处理，但替换后的同名字幕未确认入库')
            result.uploadName = ''
            return finalRemote
        }
        return remote
    }

    async function upload115LocalVideo(result, folderCid, file, onProgress, onCheck, signal, onCheckpoint, uploadMode) {
        const record = result.record
        if (uploadMode === 'web') {
            await get115WebUploadContext(signal)
            if (signal?.aborted) throw new DOMException('同步已停止', 'AbortError')
            if (result.nativeEmptyFile) {
                await recycle115ZeroByteVideo(result.nativeEmptyFile)
                result.nativeEmptyFile = null
                if (typeof onCheckpoint === 'function') await onCheckpoint()
            }
            const empty = await find115FileInFolder(folderCid, record.name)
            if (is115ZeroByteVideo(record, empty)) await recycle115ZeroByteVideo({ ...empty, parentCid: String(folderCid) })
        }
        const emptyFiles = new Map()
        let verified = null
        // 临时视频完成并核对字节数后才恢复原名，防止空文件提前被查重逻辑接受。
        for (let attempt = 0; attempt < 2; attempt += 1) {
            if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
            if (!result.uploadName) {
                result.uploadName = getLocalSyncUploadName(result).replace('.syncing-', '.syncing-' + Math.random().toString(36).slice(2, 8) + '-')
            }
            let existing = await find115FileInFolder(folderCid, result.uploadName)
            if (is115ZeroByteVideo(record, existing)) {
                if (existing.fileId) emptyFiles.set(String(existing.fileId), existing)
                result.uploadName = ''
                result.uploadName = getLocalSyncUploadName(result).replace('.syncing-', '.syncing-' + Math.random().toString(36).slice(2, 8) + '-')
                existing = null
            }
            if (!existing) {
                if (typeof onCheckpoint === 'function') await onCheckpoint()
                if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                const uploadFile = new File([file], result.uploadName, { type: file.type || 'application/octet-stream', lastModified: file.lastModified })
                if (uploadMode === 'web') await upload115WebFile(uploadFile, folderCid, onProgress, signal)
                else {
                    const uploadInfo = await init115LocalSyncUpload(uploadFile, folderCid)
                    if (!uploadInfo.instant) await uploadLocalSyncToOss(uploadFile, uploadInfo, onProgress, signal)
                }
            }
            try {
                verified = await waitFor115FileInFolder(folderCid, result.uploadName, onCheck, { signal, expectedSize: file.size })
                break
            } catch (error) {
                if (error.code !== 'ZERO_BYTE_VIDEO' || attempt === 1) throw error
                const empty = await find115FileInFolder(folderCid, result.uploadName)
                if (is115ZeroByteVideo(record, empty) && empty.fileId) emptyFiles.set(String(empty.fileId), empty)
                result.uploadName = ''
                if (typeof onCheck === 'function') onCheck(0, new Error('115视频连续两次核验为0字节，正在自动重传一次'))
            }
        }
        if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
        const original = await find115FileInFolder(folderCid, record.name)
        if (original && !is115ZeroByteVideo(record, original)) {
            throw new Error('补传期间出现了同名非空视频，已保留核验完成的临时视频：' + result.uploadName)
        }
        if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
        // 健康副本已核验，先释放空文件占用的名称，兼容禁止同目录重名的情况。
        if (original) await delete115LocalSyncFile(original, folderCid)
        await rename115LocalSyncFile(verified, record.name)
        const finalRemote = await waitFor115FileInFolder(folderCid, record.name, onCheck, {
            signal, expectedSize: file.size, expectedFileId: verified.fileId
        })
        for (const fileId of emptyFiles.keys()) {
            if (signal && signal.aborted) throw new DOMException('同步已停止', 'AbortError')
            const current = (await request115FolderChildren(folderCid)).find(item => String(item.fileId) === fileId)
            if (is115ZeroByteVideo(record, current)) await delete115LocalSyncFile(current, folderCid)
        }
        result.uploadName = ''
        return finalRemote
    }

    function normalize115SubtitleFileName(name) {
        let value = String(name || '字幕').trim() || '字幕'
        value = value.replace(/[<>:"/\\|?*]/g, '_')
        return /\.(srt|ass|ssa|vtt|sup)$/i.test(value) ? value : value + '.srt'
    }

    async function find115SubtitleFolder(parentCid, folderName) {
        const direct = await find115FolderByName(parentCid, folderName)
        if (direct && direct.folderCid) return direct
        // 有些 115 页面接口只返回当前列表的文件，不返回目录；根目录再用搜索接口兜底。
        if (String(parentCid || '0') !== '0') return null
        const keys = get115SearchKeywords(folderName)
        const searchTerms = Array.from(new Set([keys.exact, keys.fallback, folderName].filter(Boolean)))
        for (const searchTerm of searchTerms) {
            const candidates = (await request115CloudSearch(searchTerm)).map(normalize115File)
            const found = find115SubtitleFolderFromNormalizedResults(candidates, folderName)
            if (found && found.folderCid) return found
        }
        return null
    }

    async function saveSubtitleTo115SameNumberFolder(payload) {
        const data = payload || {}
        const code = String(data.code || '').trim().toUpperCase()
        const text = String(data.text || '')
        if (!/^[A-Z]{2,10}-\d{2,8}$/.test(code)) throw new Error('无法识别当前页面番号')
        if (!text.trim()) throw new Error('字幕内容为空，无法上传')
        const targetCid = getLocalSyncTargetCid()
        let stage = '查找同番号文件夹'
        let folder
        try {
            folder = await find115SubtitleFolder(targetCid, code)
        } catch (error) {
            error.message = stage + '失败：' + (error.message || '未知错误')
            throw error
        }
        if (!folder || !folder.folderCid) {
            const error = new Error('115中没有找到同番号文件夹，请先下载视频')
            error.code = 'folder-missing'
            throw error
        }
        const fileName = normalize115SubtitleFileName(data.name)
        stage = '检查字幕是否已存在'
        let existing
        try {
            existing = await find115FileInFolder(folder.folderCid, fileName)
        } catch (error) {
            error.message = stage + '失败：' + (error.message || '未知错误')
            throw error
        }
        if (existing) return { status: 'exists', fileName: fileName, folderName: folder.name, folderCid: folder.folderCid }
        const file = new File([text], fileName, { type: 'text/plain;charset=utf-8', lastModified: Date.now() })
        stage = '上传并核对字幕入库'
        let result
        try {
            result = await uploadLocalSyncFile({
                record: { file: file, fileHandle: null, name: fileName, kind: 'subtitle', size: file.size }
            }, folder.folderCid, null, null, null)
        } catch (error) {
            error.message = stage + '失败：' + (error.message || '未知错误')
            throw error
        }
        notifyLocalSyncChanged()
        return { status: 'uploaded', fileName: fileName, folderName: folder.name, folderCid: folder.folderCid, remote: result }
    }

    // 字幕搜索区通过这个桥接复用同一套 115 上传与入库核对逻辑。
    // 同时写入 unsafeWindow，兼容部分油猴管理器将两个 IIFE 放在不同窗口代理中的情况。
    window.__missav115SaveSubtitle = saveSubtitleTo115SameNumberFolder
    try {
        if (typeof unsafeWindow !== 'undefined' && unsafeWindow !== window) {
            unsafeWindow.__missav115SaveSubtitle = saveSubtitleTo115SameNumberFolder
        }
    } catch (error) {}

    function ensureLocalSyncChannel() {
        if (localSyncChannel || typeof BroadcastChannel !== 'function') return localSyncChannel
        try {
            localSyncChannel = new BroadcastChannel(LOCAL_SYNC_CHANNEL)
            localSyncChannel.addEventListener('message', event => {
                const data = event && event.data || {}
                if (data.type !== 'local-sync-changed') return
                if (localSyncState && localSyncState.directories && localSyncState.directories.length) {
                    localSyncState.remoteChanged = true
                }
            })
        } catch (error) { localSyncChannel = null }
        return localSyncChannel
    }

    function applyLocalSyncRemoteToSameName(state, sourceItem, remote, status) {
        if (!state || !sourceItem || !sourceItem.record) return
        if (is115ZeroByteVideo(sourceItem.record, remote)) throw new Error('115视频为0字节，未完成同步，请补传')
        const key = get115FileNameKey(sourceItem.record.name)
        ;(state.matches || []).forEach(item => {
            if (!item || !item.record || get115FileNameKey(item.record.name) !== key) return
            item.remote = remote || item.remote || null
            item.exists = true
            item.replaceExisting = false
            item.status = item === sourceItem ? (status || 'synced') : 'exists'
            item.error = ''
            item.selected = true
        })
    }

    function notifyLocalSyncChanged() {
        const channel = ensureLocalSyncChannel()
        if (!channel) return
        try { channel.postMessage({ type: 'local-sync-changed', at: Date.now() }) } catch (error) {}
    }

    function ensureLocalSyncTask(state, items, targetCid) {
        const requested = Array.isArray(items) ? items.filter(Boolean) : []
        if (!state.syncTask) state.syncTask = createLocalSyncTask(requested, targetCid)
        else {
            const existingKeys = new Set((state.syncTask.items || []).map(item => item && item.key).filter(Boolean))
            requested.forEach(item => {
                const key = getLocalSyncRecordKey(item.record)
                if (!key || existingKeys.has(key)) return
                state.syncTask.items.push(serializeLocalSyncTaskItem(item))
                existingKeys.add(key)
            })
            if (targetCid) state.syncTask.targetCid = String(targetCid)
            state.syncTask.status = 'running'
            state.syncTask.updatedAt = Date.now()
        }
        return state.syncTask
    }

    function snapshotLocalSyncTask(state, status) {
        if (!state || !state.syncTask) return Promise.resolve()
        const current = new Map((state.matches || []).map(item => [getLocalSyncRecordKey(item.record), item]))
        state.syncTask.items = (state.syncTask.items || []).map(saved => {
            const item = current.get(saved && saved.key)
            return item ? serializeLocalSyncTaskItem(item) : saved
        })
        state.syncTask.status = status || state.syncTask.status || 'running'
        state.syncTask.targetCid = String(state.syncTask.targetCid || '')
        state.syncTask.updatedAt = Date.now()
        const saves = [saveLocalSyncTask(state.syncTask)]
        if (typeof saveLocalSyncScan === 'function') saves.push(saveLocalSyncScan(createLocalSyncScan(state.records, state.matches)))
        return Promise.all(saves).then(() => undefined)
    }

    function enqueueLocalSyncSnapshot(state, status) {
        const previous = state.syncSnapshotQueue || Promise.resolve()
        state.syncSnapshotQueue = previous.catch(() => {}).then(() => snapshotLocalSyncTask(state, status))
        return state.syncSnapshotQueue
    }

    function ensure115LocalSyncStyles() {
        if (document.getElementById('missav-115-local-sync-styles')) return
        const style = document.createElement('style')
        style.id = 'missav-115-local-sync-styles'
        style.textContent = [
            '#missav-115-local-sync-card{position:fixed;top:16px;right:16px;left:auto;z-index:2147483645;width:310px;height:400px;min-width:280px;min-height:220px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);resize:both;overflow:auto;box-sizing:border-box;padding:12px;border:1px solid #38bdf8;border-radius:10px;background:linear-gradient(145deg,#0b1d2a,#111827);color:#e5eef7;font:12px/1.45 Arial,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.35);}',
            '#missav-115-local-sync-card.hidden{display:none!important;}',
            '#missav-115-local-sync-toggle{position:fixed;top:42%;right:0;z-index:2147483644;width:42px;min-height:92px;padding:8px 5px;border:1px solid #38bdf8;border-right:0;border-radius:10px 0 0 10px;background:linear-gradient(145deg,#0b1d2a,#0ea5e9);color:#e0f2fe;font:700 12px/1.2 Arial,sans-serif;writing-mode:vertical-rl;cursor:grab;touch-action:none;user-select:none;box-shadow:0 8px 24px rgba(0,0,0,.32);}',
            '#missav-115-local-sync-toggle.hidden{display:none!important;}',
            '#missav-115-local-sync-toggle.dragging{cursor:grabbing;opacity:.85;}',
            '.missav-115-local-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;color:#bae6fd;font-weight:800;cursor:move;touch-action:none;user-select:none;}',
            '.missav-115-local-close{border:0;background:transparent;color:#cbd5e1;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;}',
            '.missav-115-local-status{padding:7px 8px;border-radius:6px;background:rgba(15,23,42,.75);color:#cbd5e1;white-space:pre-line;}',
            '.missav-115-local-status.ok{color:#bbf7d0;}.missav-115-local-status.warn{color:#fde68a;}.missav-115-local-status.error{color:#fecaca;}',
            '.missav-115-local-controls{display:grid;gap:6px;margin-top:8px;}',
            '.missav-115-local-row{display:flex;align-items:center;gap:6px;}',
            '.missav-115-local-directories{display:grid;gap:4px;margin-top:2px;}',
            '.missav-115-local-dir{display:flex;align-items:center;gap:4px;padding:4px 6px;border:1px solid rgba(56,189,248,.2);border-radius:5px;background:rgba(15,23,42,.5);cursor:grab;}',
            '.missav-115-local-dir.dragging{opacity:.5;}.missav-115-local-dir.drag-over{border-color:#facc15;background:rgba(250,204,21,.12);}',
            '.missav-115-local-dir-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#cbd5e1;}',
            '.missav-115-local-dir-action{border:0;border-radius:3px;padding:2px 5px;background:#475569;color:#e2e8f0;font-size:10px;cursor:pointer;}.missav-115-local-dir-action:disabled{opacity:.35;cursor:not-allowed;}',
            '.missav-115-local-button{min-height:28px;padding:0 8px;border:0;border-radius:5px;background:#0ea5e9;color:#082f49;font-size:11px;font-weight:700;cursor:pointer;}',
            '.missav-115-local-button.secondary{background:#334155;color:#e2e8f0;}.missav-115-local-button.success{background:#22c55e;color:#052e16;}.missav-115-local-button.danger{background:#b91c1c;color:#fee2e2;}.missav-115-local-button:disabled{opacity:.5;cursor:not-allowed;}',
            '.missav-115-local-input{min-width:0;flex:1;height:28px;padding:0 7px;border:1px solid #475569;border-radius:5px;background:#0f172a;color:#e2e8f0;font-size:11px;}',
            '.missav-115-local-list{display:grid;gap:6px;margin-top:9px;}',
            '.missav-115-local-group{padding:7px;border:1px solid rgba(56,189,248,.25);border-radius:7px;background:rgba(15,23,42,.62);}',
            '.missav-115-local-group-head{display:flex;align-items:center;justify-content:space-between;gap:6px;color:#bae6fd;font-weight:800;cursor:pointer;list-style:none;}.missav-115-local-group-head::-webkit-details-marker{display:none;}',
            '.missav-115-local-group-sync{border:0;border-radius:4px;padding:3px 6px;background:#38bdf8;color:#082f49;font-size:10px;cursor:pointer;}',
            '.missav-115-local-file{display:flex;align-items:center;gap:5px;margin-top:5px;padding-top:5px;border-top:1px solid rgba(148,163,184,.13);}',
            '.missav-115-local-file.priority{border-left:3px solid #facc15;padding-left:4px;background:rgba(250,204,21,.08);}',
            '.missav-115-local-file-info{min-width:0;flex:1;display:grid;gap:2px;}',
            '.missav-115-local-file-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;}',
            '.missav-115-local-file-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#94a3b8;font-size:10px;}',
            '.missav-115-local-file-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#a5b4fc;font-size:10px;}',
            '.missav-115-local-file-state{color:#facc15;font-size:10px;white-space:nowrap;}.missav-115-local-file-state.exists,.missav-115-local-file-state.synced{color:#86efac;}.missav-115-local-file-state.replace{color:#f9a8d4;}.missav-115-local-file-state.error{color:#fca5a5;}',
            '.missav-115-local-file-sync{border:0;border-radius:4px;padding:3px 6px;background:#fbbf24;color:#1f2937;font-size:10px;cursor:pointer;white-space:nowrap;}',
            '.missav-115-local-filter{display:flex;align-items:center;gap:5px;margin-top:7px;color:#cbd5e1;font-size:11px;}',
            '.missav-115-local-filter input{margin:0;accent-color:#22c55e;}',
            '.missav-115-local-excluded{display:none;margin-top:7px;padding:6px;border:1px solid rgba(248,113,113,.28);border-radius:6px;background:rgba(69,10,10,.25);}',
            '.missav-115-local-excluded.open{display:grid;gap:4px;}',
            '.missav-115-local-excluded-head{display:flex;align-items:center;justify-content:space-between;gap:5px;color:#fecaca;font-size:10px;font-weight:700;}',
            '.missav-115-local-excluded-row{display:flex;align-items:center;gap:5px;color:#fecaca;font-size:10px;}',
            '.missav-115-local-excluded-code{flex:0 0 auto;color:#fde68a;font-weight:700;white-space:nowrap;}',
            '.missav-115-local-excluded-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '.missav-115-local-empty{padding:10px 4px;color:#94a3b8;text-align:center;font-size:11px;}',
            '.missav-115-local-hint{margin-top:8px;color:#8fa6b8;font-size:10px;line-height:1.4;}',
            '@media(max-width:560px){#missav-115-local-sync-card{top:10px;right:10px;width:calc(100vw - 20px);}.missav-115-local-list{max-height:270px;overflow:auto;}}'
        ].join('\n')
        document.head.appendChild(style)
    }

    function formatLocalSyncSize(size) {
        const value = Number(size) || 0
        if (!value) return '0 B'
        const units = ['B', 'KB', 'MB', 'GB', 'TB']
        let index = 0
        let current = value
        while (current >= 1024 && index < units.length - 1) { current /= 1024; index += 1 }
        return current.toFixed(index ? (current >= 10 ? 1 : 2) : 0) + ' ' + units[index]
    }

    function create115LocalSyncElement(previousState) {
        ensure115LocalSyncStyles()
        const state = previousState || {
            directories: [], records: [], matches: [], scanning: false, syncing: false, remoteChanged: false,
            folderPromises: new Map(), collapsedGroups: {}, scanAndRender: null, renderCurrent: null, setStatusCurrent: null,
            syncTask: null, taskLoading: false, taskLoadStarted: false, refreshSyncTask: null,
            syncingItems: new Map(), syncSnapshotQueue: Promise.resolve(), stopAllSyncRequested: false, pendingSyncItems: null,
            syncLeaseOwner: '', syncLeaseTimer: null, syncLeaseLost: false, syncLeasePagehideBound: false,
            statusText: '请选择要检查的本地目录', statusType: 'warn',
            hideExisting: getLocalSyncBooleanSetting(LOCAL_SYNC_HIDE_EXISTING_KEY, false),
            parentRenameSync: getLocalSyncBooleanSetting(LOCAL_SYNC_PARENT_RENAME_SYNC_KEY, false),
            showExcluded: false, excluded: loadLocalSyncExclusions()
        }
        state.folderPromises = state.folderPromises || new Map()
        state.collapsedGroups = state.collapsedGroups || {}
        state.syncTask = state.syncTask || null
        state.syncingItems = state.syncingItems || new Map()
        state.syncSnapshotQueue = state.syncSnapshotQueue || Promise.resolve()
        state.stopAllSyncRequested = Boolean(state.stopAllSyncRequested)
        state.pendingSyncItems = Array.isArray(state.pendingSyncItems) ? state.pendingSyncItems : null
        state.taskLoading = Boolean(state.taskLoading)
        state.taskLoadStarted = Boolean(state.taskLoadStarted)
        state.syncLeaseOwner = String(state.syncLeaseOwner || '')
        state.syncLeaseTimer = state.syncLeaseTimer || null
        state.syncLeaseLost = Boolean(state.syncLeaseLost)
        state.syncLeasePagehideBound = Boolean(state.syncLeasePagehideBound)
        state.parentRenameSync = Boolean(state.parentRenameSync)
        const savedUploadMode = state.uploadMode || readLocalSyncSetting('missav_115_file_upload_mode_v2', 'web')
        state.uploadMode = savedUploadMode === 'script' ? 'script' : 'web'
        state.excluded = state.excluded || loadLocalSyncExclusions()
        state.showExcluded = false
        localSyncState = state
        if (!state.syncLeasePagehideBound) {
            state.syncLeasePagehideBound = true
            window.addEventListener('pagehide', () => {
                if (state.syncLeaseOwner) releaseLocalSyncLease(state.syncLeaseOwner).catch(() => {})
            })
        }
        ensureLocalSyncChannel()
        const card = document.createElement('section')
        card.id = 'missav-115-local-sync-card'
        card.className = 'hidden'
        const savedCardTop = readLocalSyncSetting(LOCAL_SYNC_CARD_TOP_KEY, '')
        const savedCardLeft = readLocalSyncSetting(LOCAL_SYNC_CARD_LEFT_KEY, '')
        if (/^\d+(?:\.\d+)?px$/.test(String(savedCardTop))) card.style.top = String(savedCardTop)
        if (/^\d+(?:\.\d+)?px$/.test(String(savedCardLeft))) {
            card.style.left = String(savedCardLeft)
            card.style.right = 'auto'
        }
        const toggle = document.createElement('button')
        toggle.id = 'missav-115-local-sync-toggle'
        toggle.type = 'button'
        toggle.textContent = '115同步'
        toggle.dataset.missavToggleGuard = '1'
        toggle.title = '打开115本地同步面板'
        toggle.setAttribute('aria-expanded', 'false')
        const savedToggleTop = readLocalSyncSetting(LOCAL_SYNC_TOGGLE_TOP_KEY, '')
        const savedToggleLeft = readLocalSyncSetting(LOCAL_SYNC_TOGGLE_LEFT_KEY, '')
        if (/^\d+(?:\.\d+)?px$/.test(String(savedToggleTop))) {
            toggle.style.top = String(savedToggleTop)
            toggle.style.transform = 'none'
        }
        if (/^\d+(?:\.\d+)?px$/.test(String(savedToggleLeft))) {
            toggle.style.left = String(savedToggleLeft)
            toggle.style.right = 'auto'
            toggle.style.transform = 'none'
        }
        let toggleDragging = false
        let toggleMoved = false
        let toggleStartX = 0
        let toggleStartY = 0
        let toggleStartLeft = 0
        let toggleStartTop = 0
        toggle.addEventListener('pointerdown', event => {
            if (event.button !== undefined && event.button !== 0) return
            const rect = toggle.getBoundingClientRect()
            toggleDragging = true
            toggleMoved = false
            toggleStartX = event.clientX
            toggleStartY = event.clientY
            toggleStartLeft = rect.left
            toggleStartTop = rect.top
            toggle.classList.add('dragging')
            toggle.setPointerCapture?.(event.pointerId)
            event.preventDefault()
        })
        toggle.addEventListener('pointermove', event => {
            if (!toggleDragging) return
            const dx = event.clientX - toggleStartX
            const dy = event.clientY - toggleStartY
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) toggleMoved = true
            if (!toggleMoved) return
            const left = Math.max(0, Math.min(window.innerWidth - toggle.offsetWidth, toggleStartLeft + dx))
            const top = Math.max(0, Math.min(window.innerHeight - toggle.offsetHeight, toggleStartTop + dy))
            toggle.style.left = Math.round(left) + 'px'
            toggle.style.top = Math.round(top) + 'px'
            toggle.style.right = 'auto'
            toggle.style.transform = 'none'
            event.preventDefault()
        })
        const finishToggleDrag = event => {
            if (!toggleDragging) return
            toggleDragging = false
            toggle.classList.remove('dragging')
            toggle.releasePointerCapture?.(event.pointerId)
            if (toggleMoved) {
                writeLocalSyncSetting(LOCAL_SYNC_TOGGLE_TOP_KEY, toggle.style.top)
                writeLocalSyncSetting(LOCAL_SYNC_TOGGLE_LEFT_KEY, toggle.style.left)
                toggle.dataset.dragMoved = '1'
                setTimeout(() => { delete toggle.dataset.dragMoved }, 0)
            }
        }
        toggle.addEventListener('pointerup', finishToggleDrag)
        toggle.addEventListener('pointercancel', finishToggleDrag)
        const head = document.createElement('div')
        head.className = 'missav-115-local-head'
        const title = document.createElement('span')
        title.textContent = '115 · 本地视频/字幕同步'
        head.appendChild(title)
        let cardDragging = false
        let cardMoved = false
        let cardStartX = 0
        let cardStartY = 0
        let cardStartLeft = 0
        let cardStartTop = 0
        head.addEventListener('pointerdown', event => {
            if (event.button !== undefined && event.button !== 0) return
            if (event.target.closest('button, input, select, textarea')) return
            const rect = card.getBoundingClientRect()
            cardDragging = true
            cardMoved = false
            cardStartX = event.clientX
            cardStartY = event.clientY
            cardStartLeft = rect.left
            cardStartTop = rect.top
            card.setPointerCapture?.(event.pointerId)
            event.preventDefault()
        })
        head.addEventListener('pointermove', event => {
            if (!cardDragging) return
            const dx = event.clientX - cardStartX
            const dy = event.clientY - cardStartY
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) cardMoved = true
            if (!cardMoved) return
            const left = Math.max(0, Math.min(window.innerWidth - card.offsetWidth, cardStartLeft + dx))
            const top = Math.max(0, Math.min(window.innerHeight - card.offsetHeight, cardStartTop + dy))
            card.style.left = Math.round(left) + 'px'
            card.style.top = Math.round(top) + 'px'
            card.style.right = 'auto'
            event.preventDefault()
        })
        const finishCardDrag = event => {
            if (!cardDragging) return
            cardDragging = false
            card.releasePointerCapture?.(event.pointerId)
            if (cardMoved) {
                writeLocalSyncSetting(LOCAL_SYNC_CARD_TOP_KEY, card.style.top)
                writeLocalSyncSetting(LOCAL_SYNC_CARD_LEFT_KEY, card.style.left)
            }
        }
        head.addEventListener('pointerup', finishCardDrag)
        head.addEventListener('pointercancel', finishCardDrag)
        const close = document.createElement('button')
        close.className = 'missav-115-local-close'
        close.type = 'button'
        close.textContent = '×'
        close.title = '隐藏面板'
        const setPanelOpen = open => {
            const shouldOpen = Boolean(open)
            card.classList.toggle('hidden', !shouldOpen)
            toggle.setAttribute('aria-expanded', String(shouldOpen))
            toggle.title = shouldOpen ? '收起115本地同步面板' : '打开115本地同步面板'
            if (shouldOpen) state.renderCurrent?.()
            if (shouldOpen) state.loadSavedState?.()
        }
        close.addEventListener('click', event => {
            event.preventDefault()
            event.stopPropagation()
            setPanelOpen(false)
        })
        head.appendChild(close)
        card.appendChild(head)

        const status = document.createElement('div')
        status.className = 'missav-115-local-status warn'
        status.textContent = '请选择要检查的本地目录'
        card.appendChild(status)
        const controls = document.createElement('div')
        controls.className = 'missav-115-local-controls'
        const directoryRow = document.createElement('div')
        directoryRow.className = 'missav-115-local-row'
        const chooseButton = document.createElement('button')
        chooseButton.className = 'missav-115-local-button'
        chooseButton.type = 'button'
        chooseButton.textContent = '添加本地目录'
        const rescanButton = document.createElement('button')
        rescanButton.className = 'missav-115-local-button secondary'
        rescanButton.type = 'button'
        rescanButton.textContent = '手动扫描'
        rescanButton.disabled = true
        directoryRow.append(chooseButton, rescanButton)
        controls.appendChild(directoryRow)
        const directoryList = document.createElement('div')
        directoryList.className = 'missav-115-local-directories'
        controls.appendChild(directoryList)
        const targetRow = document.createElement('div')
        targetRow.className = 'missav-115-local-row'
        const targetLabel = document.createElement('span')
        targetLabel.textContent = '目标CID'
        const targetInput = document.createElement('input')
        targetInput.className = 'missav-115-local-input'
        targetInput.value = getLocalSyncTargetCid()
        targetInput.placeholder = '留空自动选择，也可填已有目录CID'
        targetInput.title = '优先使用已有视频的上级目录；留空时自动查找顶级“云下载”，仅在其中创建影片子目录；其他已有目录直接上传；禁止根目录CID 0'
        targetRow.append(targetLabel, targetInput)
        controls.appendChild(targetRow)
        const uploadRow = document.createElement('label')
        uploadRow.className = 'missav-115-local-row'
        uploadRow.textContent = '上传方式 '
        const uploadMode = document.createElement('select')
        for (const [value, text] of [['web', '115网页自动上传'], ['script', '备用脚本上传']]) {
            const option = document.createElement('option')
            option.value = value; option.textContent = text
            uploadMode.appendChild(option)
        }
        uploadMode.value = state.uploadMode
        uploadMode.addEventListener('change', () => {
            state.uploadMode = uploadMode.value
            writeLocalSyncSetting('missav_115_file_upload_mode_v2', state.uploadMode)
        })
        uploadRow.appendChild(uploadMode)
        controls.appendChild(uploadRow)
        const syncRow = document.createElement('div')
        syncRow.className = 'missav-115-local-row'
        const syncSelected = document.createElement('button')
        syncSelected.className = 'missav-115-local-button success'
        syncSelected.type = 'button'
        syncSelected.textContent = '同步选中'
        const syncAll = document.createElement('button')
        syncAll.className = 'missav-115-local-button success'
        syncAll.type = 'button'
        syncAll.textContent = '同步全部待同步'
        const refreshTaskButton = document.createElement('button')
        refreshTaskButton.className = 'missav-115-local-button secondary'
        refreshTaskButton.type = 'button'
        refreshTaskButton.textContent = '刷新同步状态'
        refreshTaskButton.title = '独立刷新同步任务，不重新扫描本地目录'
        const stopAllButton = document.createElement('button')
        stopAllButton.className = 'missav-115-local-button danger'
        stopAllButton.type = 'button'
        stopAllButton.textContent = '停止全部同步'
        stopAllButton.title = '停止当前所有上传，已完成文件保留，未完成文件稍后可继续'
        const forceLeaseButton = document.createElement('button')
        forceLeaseButton.className = 'missav-115-local-button danger'
        forceLeaseButton.type = 'button'
        forceLeaseButton.textContent = '强制接管同步'
        forceLeaseButton.title = '确认其他窗口已经停止或卡住时，接管同步锁并停止旧窗口任务'
        forceLeaseButton.style.display = 'none'
        syncSelected.disabled = true
        syncAll.disabled = true
        refreshTaskButton.disabled = false
        stopAllButton.disabled = true
        syncRow.append(syncSelected, syncAll, refreshTaskButton, stopAllButton, forceLeaseButton)
        controls.appendChild(syncRow)
        controls.appendChild(create115ZeroByteSection(state, remote => {
            const local = state.matches.find(item => item.record.kind === 'video' && get115FileNameKey(item.record.name) === get115FileNameKey(remote.name))
            if (!local) { state.setStatusCurrent('请先添加含有 ' + remote.name + ' 的本地目录并手动扫描，再补传', 'warn'); return }
            local.exists = false; local.status = 'replace'; local.remote = remote; local.repairFolderCid = remote.parentCid
            syncItems([local])
        }))

        const filterRow = document.createElement('div')
        filterRow.className = 'missav-115-local-filter'
        const hideExistingInput = document.createElement('input')
        hideExistingInput.type = 'checkbox'
        hideExistingInput.checked = Boolean(state.hideExisting)
        const hideExistingLabel = document.createElement('label')
        hideExistingLabel.textContent = '只显示待同步文件'
        hideExistingLabel.prepend(hideExistingInput)
        filterRow.appendChild(hideExistingLabel)
        const excludedToggle = document.createElement('button')
        excludedToggle.className = 'missav-115-local-dir-action'
        excludedToggle.type = 'button'
        excludedToggle.textContent = '排除历史'
        excludedToggle.title = '查看或恢复已排除的文件'
        filterRow.appendChild(excludedToggle)
        const followRenameInput = document.createElement('input')
        followRenameInput.type = 'checkbox'
        followRenameInput.checked = Boolean(state.parentRenameSync)
        const followRenameLabel = document.createElement('label')
        followRenameLabel.title = '在115网盘内重命名视频文件后，将其所在的上级目录改为视频文件名（不含扩展名）'
        followRenameLabel.textContent = '视频改名同步上级目录'
        followRenameLabel.prepend(followRenameInput)
        filterRow.appendChild(followRenameLabel)
        controls.appendChild(filterRow)
        card.appendChild(controls)

        const excludedHistory = document.createElement('div')
        excludedHistory.className = 'missav-115-local-excluded'
        card.appendChild(excludedHistory)
        const list = document.createElement('div')
        list.className = 'missav-115-local-list'
        card.appendChild(list)
        const hint = document.createElement('div')
        hint.className = 'missav-115-local-hint'
        hint.textContent = '仅手动扫描；新添加目录默认最高优先级。优先使用已有视频的上级目录；目标CID留空自动选择，仅在顶级“云下载”下创建影片目录，禁止使用根目录。同步后以目标文件夹中的实际文件为准。改名开关只处理115内的视频文件。'
        card.appendChild(hint)
        toggle.addEventListener('click', event => {
            if (toggle.dataset.dragMoved === '1') {
                event.preventDefault()
                event.stopPropagation()
                return
            }
            event.preventDefault()
            event.stopPropagation()
            setPanelOpen(card.classList.contains('hidden'))
        })
        document.documentElement.appendChild(toggle)
        document.documentElement.appendChild(card)
        restore115CardSize(card)

        const setStatus = (text, type) => {
            state.statusText = String(text || '')
            state.statusType = type || ''
            status.className = 'missav-115-local-status ' + (type || '')
            status.textContent = state.statusText
        }
        state.setStatusCurrent = setStatus
        setStatus(state.statusText || '请选择要检查的本地目录', state.statusType || 'warn')
        const persistDirectories = () => saveLocalSyncDirectoryHandles(state.directories).catch(error => {
            setStatus('目录顺序已更新，但保存失败：' + (error && error.message || error || '未知错误'), 'error')
        })
        const reorderDirectories = (fromIndex, targetIndex) => {
            if (fromIndex === targetIndex || fromIndex < 0 || targetIndex < 0 || fromIndex >= state.directories.length || targetIndex >= state.directories.length) return
            const [entry] = state.directories.splice(fromIndex, 1)
            state.directories.splice(targetIndex, 0, entry)
            state.matches = []; state.records = []
            clearLocalSyncScan().catch(() => {})
            persistDirectories(); renderDirectories(); render()
            setStatus('目录优先级已调整，请点击“手动扫描”更新结果', 'warn')
        }
        const renderDirectories = () => {
            directoryList.replaceChildren()
            let draggedIndex = -1
            state.directories.forEach((entry, index) => {
                const row = document.createElement('div')
                row.className = 'missav-115-local-dir'
                row.draggable = true
                row.title = '按住拖动可调整目录优先级'
                row.addEventListener('dragstart', event => {
                    draggedIndex = index
                    row.classList.add('dragging')
                    if (event.dataTransfer) {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', String(index))
                    }
                })
                row.addEventListener('dragover', event => {
                    event.preventDefault()
                    if (draggedIndex !== index) row.classList.add('drag-over')
                    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
                })
                row.addEventListener('dragleave', () => row.classList.remove('drag-over'))
                row.addEventListener('drop', event => {
                    event.preventDefault()
                    row.classList.remove('drag-over')
                    const fromIndex = draggedIndex >= 0 ? draggedIndex : Number(event.dataTransfer && event.dataTransfer.getData('text/plain'))
                    reorderDirectories(fromIndex, index)
                    draggedIndex = -1
                })
                row.addEventListener('dragend', () => {
                    draggedIndex = -1
                    row.classList.remove('dragging')
                    directoryList.querySelectorAll('.drag-over').forEach(item => item.classList.remove('drag-over'))
                })
                const name = document.createElement('span')
                name.className = 'missav-115-local-dir-name'
                name.textContent = (index + 1) + '. ' + entry.name + (index === 0 ? '（最高优先级）' : '')
                name.title = '拖动本行调整优先级：' + entry.name
                row.appendChild(name)
                const up = document.createElement('button')
                up.className = 'missav-115-local-dir-action'
                up.type = 'button'
                up.textContent = '↑'
                up.title = '提高优先级'
                up.disabled = index === 0
                up.addEventListener('click', () => {
                    reorderDirectories(index, index - 1)
                })
                row.appendChild(up)
                const down = document.createElement('button')
                down.className = 'missav-115-local-dir-action'
                down.type = 'button'
                down.textContent = '↓'
                down.title = '降低优先级'
                down.disabled = index === state.directories.length - 1
                down.addEventListener('click', () => {
                    reorderDirectories(index, index + 1)
                })
                row.appendChild(down)
                const remove = document.createElement('button')
                remove.className = 'missav-115-local-dir-action'
                remove.type = 'button'
                remove.textContent = '移除'
                remove.title = '移除目录授权'
                remove.addEventListener('click', () => {
                    state.directories.splice(index, 1)
                    state.matches = []; state.records = []
                    clearLocalSyncScan().catch(() => {})
                    persistDirectories(); renderDirectories(); render();
                    setStatus(state.directories.length ? '目录已移除，请点击“手动扫描”更新结果' : '请添加至少一个本地目录', 'warn')
                })
                row.appendChild(remove)
                directoryList.appendChild(row)
            })
        }
        const isItemExcluded = item => Boolean(item && (item.excluded || state.excluded[getLocalSyncRecordKey(item.record)]))
        const isExistingItem = item => Boolean(item && (item.exists || item.status === 'exists' || item.status === 'synced'))
        const getPending = () => state.matches.filter(item => !isItemExcluded(item) && !item.exists && ['pending', 'replace', 'failed', 'check-error', 'paused'].includes(item.status))
        const matchesExcludedEntry = (record, entry) => {
            if (!record || !entry) return false
            if (entry.key && getLocalSyncRecordKey(record) === String(entry.key)) return true
            return get115FileNameKey(record.sourceName || '') === get115FileNameKey(entry.sourceName || '') &&
                get115FileNameKey(record.relativePath || record.name || '') === get115FileNameKey(entry.relativePath || entry.name || '') &&
                get115FileNameKey(record.name || '') === get115FileNameKey(entry.name || '')
        }
        const restoreExcludedEntries = async entriesToRestore => {
            const entries = (Array.isArray(entriesToRestore) ? entriesToRestore : []).filter(entry => entry && entry.key)
            if (!entries.length) return
            const entryList = entries.map(entry => ({ ...entry }))
            entryList.forEach(entry => { delete state.excluded[entry.key] })
            state.matches.forEach(item => {
                if (entryList.some(entry => matchesExcludedEntry(item.record, entry))) {
                    item.excluded = false
                    item.selected = true
                }
            })
            saveLocalSyncExclusions(state.excluded)
            render()
            const currentMatches = state.matches.filter(item => entryList.some(entry => matchesExcludedEntry(item.record, entry)))
            if (currentMatches.length) {
                const hiddenByExistingFilter = state.hideExisting && currentMatches.some(isExistingItem)
                setStatus('已恢复 ' + entryList.length + ' 条' +
                    (hiddenByExistingFilter ? '；其中已有115文件的内容受“只显示待同步文件”筛选影响' : '，现在可以同步'),
                    hiddenByExistingFilter ? 'warn' : 'ok')
                return
            }
            if (state.scanning) {
                setStatus('已恢复 ' + entryList.length + ' 条，当前扫描完成后会显示', 'warn')
                return
            }
            if (state.syncing) {
                setStatus('已恢复 ' + entryList.length + ' 条，请在当前同步完成后点击“手动扫描”', 'warn')
                return
            }
            if (state.directories.length) {
                setStatus('已恢复 ' + entryList.length + ' 条，正在重新扫描…', 'warn')
                await state.scanAndRender()
                return
            }
            setStatus('已恢复 ' + entryList.length + ' 条；添加本地目录后点击“手动扫描”即可显示', 'ok')
        }
        const renderExcludedHistory = () => {
            const entries = Object.values(state.excluded || {}).sort((a, b) => Number(b.excludedAt || 0) - Number(a.excludedAt || 0))
            excludedToggle.textContent = entries.length ? '排除历史（' + entries.length + '）' : '排除历史'
            excludedHistory.classList.toggle('open', Boolean(state.showExcluded))
            excludedHistory.replaceChildren()
            if (!state.showExcluded) return
            const historyHead = document.createElement('div')
            historyHead.className = 'missav-115-local-excluded-head'
            historyHead.style.cssText = 'display:flex!important;align-items:center;justify-content:space-between;gap:5px;'
            const historyTitle = document.createElement('span')
            historyTitle.textContent = '已排除的上传内容'
            historyHead.appendChild(historyTitle)
            if (entries.length) {
                const restoreAll = document.createElement('button')
                restoreAll.className = 'missav-115-local-dir-action'
                restoreAll.type = 'button'
                restoreAll.textContent = '恢复全部'
                restoreAll.style.cssText = 'display:inline-block!important;visibility:visible!important;flex:0 0 auto!important;white-space:nowrap!important;padding:3px 7px!important;background:#475569!important;color:#e2e8f0!important;border:0!important;border-radius:3px!important;font-size:10px!important;cursor:pointer!important;'
                restoreAll.addEventListener('click', () => restoreExcludedEntries(entries))
                historyHead.appendChild(restoreAll)
            }
            excludedHistory.appendChild(historyHead)
            if (!entries.length) {
                const empty = document.createElement('div')
                empty.className = 'missav-115-local-empty'
                empty.textContent = '暂无排除记录'
                excludedHistory.appendChild(empty)
                return
            }
            entries.forEach(entry => {
                const row = document.createElement('div')
                row.className = 'missav-115-local-excluded-row'
                row.style.cssText = 'display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;align-items:center;gap:5px;'
                const code = document.createElement('span')
                code.className = 'missav-115-local-excluded-code'
                code.textContent = entry.code || '未编号'
                code.title = entry.code || ''
                row.appendChild(code)
                const name = document.createElement('span')
                name.className = 'missav-115-local-excluded-name'
                name.textContent = entry.name || entry.relativePath || '未命名文件'
                name.title = [entry.sourceName, entry.relativePath].filter(Boolean).join(' / ')
                row.appendChild(name)
                const restore = document.createElement('button')
                restore.className = 'missav-115-local-dir-action'
                restore.type = 'button'
                restore.textContent = '恢复'
                restore.setAttribute('aria-label', '恢复 ' + (entry.name || '该文件'))
                restore.style.cssText = 'display:inline-block!important;visibility:visible!important;position:static!important;flex:0 0 auto!important;white-space:nowrap!important;width:auto!important;min-width:34px!important;padding:3px 7px!important;background:#16a34a!important;color:#f0fdf4!important;border:0!important;border-radius:3px!important;font-size:10px!important;line-height:1.2!important;cursor:pointer!important;'
                restore.addEventListener('click', () => restoreExcludedEntries([entry]))
                row.appendChild(restore)
                excludedHistory.appendChild(row)
            })
        }
        const render = () => {
            if (card.classList.contains('hidden')) { updateButtons(); return }
            list.replaceChildren()
            const groups = new Map()
            state.matches.forEach(item => {
                if (isItemExcluded(item)) return
                if (state.hideExisting && isExistingItem(item)) return
                if (!groups.has(item.record.code)) groups.set(item.record.code, [])
                groups.get(item.record.code).push(item)
            })
            renderExcludedHistory()
            if (!groups.size) {
                const empty = document.createElement('div')
                empty.className = 'missav-115-local-empty'
                empty.textContent = state.matches.length
                    ? (state.hideExisting ? '没有待同步文件；可取消“只显示待同步文件”查看已存在文件' : '当前文件均已排除')
                    : '请添加目录并点击“手动扫描”'
                list.appendChild(empty)
            }
            groups.forEach((items, code) => {
                const group = document.createElement('details')
                group.className = 'missav-115-local-group'
                group.open = state.collapsedGroups[code] !== true
                group.addEventListener('toggle', () => { state.collapsedGroups[code] = !group.open })
                const groupHead = document.createElement('summary')
                groupHead.className = 'missav-115-local-group-head'
                groupHead.addEventListener('click', event => {
                    if (event.target.closest('button')) event.preventDefault()
                })
                const groupTitle = document.createElement('span')
                groupTitle.textContent = code + ' · ' + items.length + ' 个文件'
                const groupButton = document.createElement('button')
                groupButton.className = 'missav-115-local-group-sync'
                groupButton.type = 'button'
                groupButton.textContent = '同步该番号'
                groupButton.disabled = state.syncing || !items.some(item => !item.exists && ['pending', 'replace', 'failed', 'check-error', 'paused'].includes(item.status))
                groupButton.addEventListener('click', event => {
                    event.preventDefault()
                    event.stopPropagation()
                    syncItems(items)
                })
                groupHead.append(groupTitle, groupButton)
                group.appendChild(groupHead)
                items.forEach(item => {
                    const row = document.createElement('div')
                    row.className = 'missav-115-local-file' + (item.record.isPriorityDuplicate ? ' priority' : '')
                    const checkbox = document.createElement('input')
                    checkbox.type = 'checkbox'
                    const alreadyExists = isExistingItem(item)
                    checkbox.checked = alreadyExists || Boolean(item.selected)
                    checkbox.disabled = state.syncing || alreadyExists || item.status === 'syncing'
                    checkbox.addEventListener('change', () => { item.selected = checkbox.checked; updateButtons() })
                    row.appendChild(checkbox)
                    const info = document.createElement('div')
                    info.className = 'missav-115-local-file-info'
                    const name = document.createElement('span')
                    name.className = 'missav-115-local-file-name'
                    name.textContent = item.record.name
                    name.title = item.record.relativePath
                    info.appendChild(name)
                    const path = document.createElement('span')
                    path.className = 'missav-115-local-file-path'
                    path.textContent = [item.record.sourceName, item.record.relativePath].filter(Boolean).join('\\')
                    path.title = path.textContent
                    info.appendChild(path)
                    const meta = document.createElement('span')
                    meta.className = 'missav-115-local-file-meta'
                    const priorityText = item.record.isPriorityDuplicate ? ' · 高优先级目录' : ''
                    const remoteText = item.remote
                        ? ' · 115 ' + (is115ZeroByteVideo(item.record, item.remote) ? '0 B' : format115FileSize(item.remote.sizeBytes)) + ' · ' + item.remote.name
                        : ''
                    meta.textContent = (item.record.kind === 'video' ? '视频 ' : '字幕 ') + '本地 ' + formatLocalSyncSize(item.record.size) + priorityText + remoteText
                    meta.title = item.remote && item.remote.name ? item.remote.name : ''
                    info.appendChild(meta)
                    row.appendChild(info)
                    const stateText = document.createElement('span')
                    stateText.className = 'missav-115-local-file-state ' + (item.status === 'exists' || item.status === 'synced' || item.status === 'replace' ? item.status : item.status === 'check-error' || item.status === 'failed' || item.status === 'paused' ? 'error' : '')
                    stateText.textContent = item.exists ? '已存在' : item.status === 'syncing' ? '同步中' : item.status === 'synced' ? '已同步' : item.status === 'replace' ? (is115ZeroByteVideo(item.record, item.remote) ? '0KB待补传' : '优先替换') : item.status === 'check-error' ? '查询失败' : item.status === 'failed' ? '失败' : item.status === 'paused' ? '已停止' : '待同步'
                    stateText.title = item.error || (item.remote && item.remote.name) || ''
                    row.appendChild(stateText)
                    if (!item.exists && item.status === 'syncing') {
                        const stopButton = document.createElement('button')
                        stopButton.className = 'missav-115-local-file-sync'
                        stopButton.type = 'button'
                        stopButton.textContent = '停止'
                        stopButton.title = '停止这个文件的同步，其他文件继续'
                        stopButton.style.background = '#ef4444'
                        stopButton.style.color = '#fff1f2'
                        stopButton.addEventListener('click', () => stopSyncItem(item))
                        row.appendChild(stopButton)
                    } else if (!item.exists) {
                        const syncButton = document.createElement('button')
                        syncButton.className = 'missav-115-local-file-sync'
                        syncButton.type = 'button'
                        syncButton.textContent = item.status === 'replace' ? '替换' : '同步'
                        syncButton.disabled = state.syncing || item.status === 'syncing'
                        syncButton.addEventListener('click', () => syncItems([item]))
                        row.appendChild(syncButton)
                        const excludeButton = document.createElement('button')
                        excludeButton.className = 'missav-115-local-dir-action'
                        excludeButton.type = 'button'
                        excludeButton.textContent = '排除'
                        excludeButton.title = '不再在主列表显示，也不会被批量同步'
                        excludeButton.addEventListener('click', () => {
                            const key = getLocalSyncRecordKey(item.record)
                            if (!key) return
                            state.excluded[key] = {
                                key: key,
                                code: item.record.code,
                                name: item.record.name,
                                relativePath: item.record.relativePath,
                                sourceName: item.record.sourceName,
                                excludedAt: Date.now()
                            }
                            item.excluded = true
                            item.selected = false
                            saveLocalSyncExclusions(state.excluded)
                            render()
                            setStatus('已排除：' + item.record.name + '，可在“排除历史”中恢复', 'ok')
                        })
                        row.appendChild(excludeButton)
                    }
                    group.appendChild(row)
                })
                list.appendChild(group)
            })
            updateButtons()
        }
        state.renderCurrent = render
        hideExistingInput.addEventListener('change', () => {
            state.hideExisting = hideExistingInput.checked
            writeLocalSyncSetting(LOCAL_SYNC_HIDE_EXISTING_KEY, state.hideExisting)
            render()
        })
        followRenameInput.addEventListener('change', () => {
            state.parentRenameSync = followRenameInput.checked
            state.folderPromises.clear()
            writeLocalSyncSetting(LOCAL_SYNC_PARENT_RENAME_SYNC_KEY, state.parentRenameSync)
            setStatus(state.parentRenameSync
                ? '已开启：115内重命名视频后，将同步修改上级目录名。'
                : '已关闭：115内重命名视频不会自动修改上级目录。', 'ok')
        })
        excludedToggle.addEventListener('click', () => {
            state.showExcluded = !state.showExcluded
            render()
        })
        const updateButtons = () => {
            const pending = getPending()
            syncSelected.disabled = state.syncing || !pending.some(item => item.selected)
            syncAll.disabled = state.syncing || pending.length === 0
            refreshTaskButton.disabled = state.syncing || state.scanning || state.taskLoading
            stopAllButton.disabled = !state.syncing || !state.syncingItems.size
            rescanButton.disabled = state.scanning || state.syncing || !state.directories.length
        }
        const stopSyncItem = item => {
            if (!item || !item.syncController) return
            item.syncStopRequested = true
            item.syncController.abort()
            setStatus('正在停止：' + item.record.name + '；其他文件继续同步', 'warn')
        }
        const stopAllSync = () => {
            if (!state.syncingItems.size) return
            state.stopAllSyncRequested = true
            state.syncingItems.forEach(item => {
                item.syncStopRequested = true
                item.syncController && item.syncController.abort()
            })
            setStatus('正在停止全部同步；已完成文件保留，未完成文件会保存为待继续', 'warn')
        }
        const forceTakeOverSyncLease = async () => {
            const items = state.pendingSyncItems && state.pendingSyncItems.length
                ? state.pendingSyncItems.slice()
                : getPending()
            if (!items.length) {
                forceLeaseButton.style.display = 'none'
                setStatus('当前没有待同步文件', 'ok')
                return
            }
            const owner = state.syncLeaseOwner || (typeof createLocalSyncLeaseOwner === 'function' ? createLocalSyncLeaseOwner() : 'local-sync')
            forceLeaseButton.disabled = true
            setStatus('正在接管同步锁，并通知旧窗口停止…', 'warn')
            try {
                const acquired = typeof acquireLocalSyncLease === 'function' ? await acquireLocalSyncLease(owner, true) : true
                if (!acquired) throw new Error('无法接管同步锁')
                state.syncLeaseOwner = owner
                state.pendingSyncItems = null
                forceLeaseButton.style.display = 'none'
                await syncItems(items)
            } catch (error) {
                forceLeaseButton.disabled = false
                setStatus('强制接管失败：' + (error && error.message || error || '未知错误'), 'error')
            }
        }
        const syncItems = async items => {
            if (state.syncing || !state.directories.length) return
            const requestedByName = new Map()
            for (const item of Array.isArray(items) ? items : []) {
                if (!item || isItemExcluded(item) || item.exists || item.status === 'synced') continue
                const name = get115FileNameKey(item.record.name)
                const previous = requestedByName.get(name)
                if (!previous || (item.record.sourceIndex || 0) < (previous.record.sourceIndex || 0)) {
                    requestedByName.set(name, item)
                }
            }
            const requestedItems = Array.from(requestedByName.values())
            if (!requestedItems.length) {
                state.setStatusCurrent('没有需要同步的文件', 'ok')
                updateButtons()
                return
            }
            const targetCid = String(targetInput.value || (state.syncTask && state.syncTask.targetCid) || '').trim()
            if (targetCid && (!/^\d+$/.test(targetCid) || targetCid === '0')) { state.setStatusCurrent('目标CID可留空自动选择，或填写已有目录的非零CID；禁止使用根目录', 'error'); return }
            targetInput.value = targetCid
            saveLocalSyncTargetCid(targetCid)
            ensureLocalSyncTask(state, requestedItems, targetCid)
            const leaseOwner = state.syncLeaseOwner || (typeof createLocalSyncLeaseOwner === 'function' ? createLocalSyncLeaseOwner() : 'local-sync')
            const leaseAcquired = typeof acquireLocalSyncLease === 'function' ? await acquireLocalSyncLease(leaseOwner) : true
            if (!leaseAcquired) {
                state.pendingSyncItems = requestedItems.slice()
                forceLeaseButton.disabled = false
                forceLeaseButton.style.display = 'inline-block'
                state.setStatusCurrent('另一个窗口正在同步此任务；确认旧窗口已停止后，可点击“强制接管同步”', 'warn')
                return
            }
            forceLeaseButton.style.display = 'none'
            state.pendingSyncItems = null
            state.syncLeaseOwner = leaseOwner
            state.syncLeaseLost = false
            if (!state.syncLeaseTimer && typeof setInterval === 'function') {
                state.syncLeaseTimer = setInterval(() => {
                    renewLocalSyncLease(leaseOwner).then(ok => {
                        if (!ok) {
                            state.syncLeaseLost = true
                            state.stopAllSyncRequested = true
                            state.syncingItems.forEach(item => {
                                item.syncStopRequested = true
                                item.syncController && item.syncController.abort()
                            })
                            state.setStatusCurrent('同步锁已被其他窗口接管，当前任务将在本轮结束后暂停', 'error')
                        }
                    }).catch(() => {})
                }, LOCAL_SYNC_LEASE_RENEW_INTERVAL)
            }
            state.syncing = true
            uploadMode.disabled = true
            const batchUploadMode = state.uploadMode
            const concurrency = LOCAL_SYNC_CONCURRENCY
            state.stopAllSyncRequested = false
            updateButtons()
            state.setStatusCurrent('正在自动同步 ' + requestedItems.length + ' 个文件（最多 ' + concurrency + ' 个同时上传）', 'warn')
            try {
                await enqueueLocalSyncSnapshot(state, 'running')
                const processSyncItem = async item => {
                    if (isItemExcluded(item) || item.exists || item.status === 'synced') return
                    if (state.stopAllSyncRequested) {
                        item.status = 'paused'
                        item.error = '已停止全部同步，可继续同步'
                        await enqueueLocalSyncSnapshot(state, 'running')
                        state.renderCurrent()
                        return
                    }
                    const itemKey = getLocalSyncRecordKey(item.record)
                    const controller = new AbortController()
                    item.syncController = controller
                    item.syncStopRequested = false
                    state.syncingItems.set(itemKey, item)
                    item.status = 'syncing'; item.error = ''; state.renderCurrent(); updateButtons()
                    try {
                        const leaseValid = typeof renewLocalSyncLease === 'function' ? await renewLocalSyncLease(leaseOwner) : true
                        if (state.syncLeaseLost || !leaseValid) throw new Error('同步锁已失效，请点击“刷新同步状态”继续')
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        await enqueueLocalSyncSnapshot(state, 'running')
                        const freshItems = await query115LocalSyncRemoteFiles(item.record.code)
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        const groupRecords = state.matches
                            .filter(match => match.record.code === item.record.code)
                            .map(match => match.record)
                        const freshRemote = find115LocalSyncScopedRemoteByRecord(freshItems, item.record, groupRecords, item.record.code)
                        const wantsReplacement = item.replaceExisting && item.record.kind === 'subtitle' && item.record.preferSubtitle
                        if (!item.repairFolderCid && freshRemote && !wantsReplacement && !is115ZeroByteVideo(item.record, freshRemote)) {
                            if (item.nativeEmptyFile) {
                                if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                                await recycle115ZeroByteVideo(item.nativeEmptyFile)
                                item.nativeEmptyFile = null
                            }
                            applyLocalSyncRemoteToSameName(state, item, freshRemote, 'exists')
                            await enqueueLocalSyncSnapshot(state, 'running')
                            state.renderCurrent()
                            return
                        }
                        let folderPromise = state.folderPromises.get(item.record.code)
                        if (!folderPromise && !item.repairFolderCid) {
                            folderPromise = resolve115LocalSyncFolder(item.record.code, groupRecords, freshItems, targetCid)
                            state.folderPromises.set(item.record.code, folderPromise)
                        }
                        const folderCid = item.repairFolderCid || await folderPromise
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        item.folderCid = folderCid
                        const remoteInFolder = await find115FileInFolder(folderCid, item.record.name)
                        const file = wantsReplacement && remoteInFolder
                            ? (item.record.fileHandle?.getFile ? await item.record.fileHandle.getFile() : item.record.file)
                            : null
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        const replaceRemote = wantsReplacement && await shouldReplace115LocalSubtitle(item.record, remoteInFolder, file)
                            ? remoteInFolder : null
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        if (remoteInFolder && !replaceRemote && !is115ZeroByteVideo(item.record, remoteInFolder)) {
                            applyLocalSyncRemoteToSameName(state, item, remoteInFolder, 'exists')
                            return
                        }
                        if (replaceRemote) item.uploadName = getLocalSyncUploadName(item)
                        await enqueueLocalSyncSnapshot(state, 'running')
                        if (controller.signal.aborted) throw new DOMException('同步已停止', 'AbortError')
                        item.remote = await uploadLocalSyncFile(item, folderCid, event => {
                            if (event && event.total) state.setStatusCurrent('正在上传 ' + item.record.name + '：' + Math.round(event.loaded / event.total * 100) + '%', 'warn')
                        }, replaceRemote, (attempt, error) => {
                            state.setStatusCurrent('持续检测 ' + item.record.name + ' 是否已完成（第 ' + attempt + ' 次）' + (error ? '，' + error.message : ''), 'warn')
                        }, { signal: controller.signal, file: file, uploadMode: batchUploadMode, onCheckpoint: () => enqueueLocalSyncSnapshot(state, 'running') })
                        applyLocalSyncRemoteToSameName(state, item, item.remote, 'synced')
                    } catch (error) {
                        const stopped = item.syncStopRequested || controller.signal.aborted || error && error.name === 'AbortError'
                        item.status = stopped ? 'paused' : 'failed'
                        item.error = stopped ? '已手动停止，可继续同步' : error && error.message || String(error || '同步失败')
                    } finally {
                        item.syncController = null
                        state.syncingItems.delete(itemKey)
                        await enqueueLocalSyncSnapshot(state, 'running')
                        state.renderCurrent()
                    }
                }
                let nextItemIndex = 0
                const syncWorker = async () => {
                    while (true) {
                        const item = requestedItems[nextItemIndex++]
                        if (!item) return
                        await processSyncItem(item)
                    }
                }
                await Promise.all(Array.from({ length: Math.min(concurrency, requestedItems.length) }, () => syncWorker()))
                const taskKeys = new Set((state.syncTask && state.syncTask.items || []).map(item => item && item.key).filter(Boolean))
                const taskItems = state.matches.filter(item => taskKeys.has(getLocalSyncRecordKey(item.record)))
                const failed = taskItems.filter(item => item.status === 'failed' || item.status === 'check-error').length
                const remaining = taskItems.filter(item => !(item.exists || item.status === 'exists' || item.status === 'synced') && ['pending', 'replace', 'failed', 'check-error', 'paused'].includes(item.status)).length
                if (failed || remaining) {
                    await enqueueLocalSyncSnapshot(state, 'paused')
                    state.setStatusCurrent((state.stopAllSyncRequested ? '已停止同步；' : '同步暂停；') + '有 ' + (failed || remaining) + ' 个文件未完成，可继续同步；不会因页面刷新丢失任务', 'warn')
                } else {
                    await clearLocalSyncTask()
                    state.syncTask = null
                    state.setStatusCurrent('同步完成：已有文件已跳过，已逐个确认写入目标文件夹（网页上传记录可能不显示）', 'ok')
                }
                notifyLocalSyncChanged()
            } catch (error) {
                const message = error && error.message || String(error || '同步任务保存失败')
                try { await enqueueLocalSyncSnapshot(state, 'paused') } catch (saveError) {}
                state.setStatusCurrent('同步已暂停：' + message + '；可点击“刷新同步状态”继续', 'error')
            } finally {
                state.syncing = false
                uploadMode.disabled = false
                state.stopAllSyncRequested = false
                state.syncingItems.clear()
                state.folderPromises.clear()
                if (state.syncLeaseTimer) clearInterval(state.syncLeaseTimer)
                state.syncLeaseTimer = null
                state.syncLeaseOwner = ''
                if (typeof releaseLocalSyncLease === 'function') await releaseLocalSyncLease(leaseOwner).catch(() => {})
                state.renderCurrent()
            }
        }
        state.scanAndRender = async () => {
            if (state.scanning || state.syncing || !state.directories.length) return
            state.scanning = true; state.remoteChanged = false; updateButtons(); state.setStatusCurrent('正在扫描本地目录…', 'warn')
            try {
                state.records = await scanLocalSyncDirectories(state.directories)
                state.setStatusCurrent('已找到 ' + state.records.length + ' 个带番号的视频/字幕，正在反查115…', 'warn')
                state.matches = await find115LocalSyncMatches(state.records, (done, total, code, error) => {
                    state.setStatusCurrent('正在反查115：' + done + '/' + total + '（' + code + '）' + (error ? '\n' + (error.message || '查询失败') : ''), error ? 'error' : 'warn')
                }, targetInput.value)
                saveLocalSyncScan(createLocalSyncScan(state.records, state.matches)).catch(() => {})
                const existing = state.matches.filter(item => !isItemExcluded(item) && item.exists).length
                const replace = state.matches.filter(item => !isItemExcluded(item) && item.status === 'replace').length
                const pending = state.matches.filter(item => !isItemExcluded(item) && !item.exists && item.status === 'pending').length
                const failed = state.matches.filter(item => !isItemExcluded(item) && item.status === 'check-error').length
                state.setStatusCurrent('本地 ' + state.matches.length + ' 个文件：115已有 ' + existing + ' 个，优先替换字幕 ' + replace + ' 个，待同步 ' + pending + ' 个' + (failed ? '，查询失败 ' + failed + ' 个' : ''), failed ? 'warn' : 'ok')
                state.renderCurrent()
            } catch (error) {
                state.setStatusCurrent(error && error.message || String(error || '扫描失败'), 'error')
            } finally { state.scanning = false; updateButtons() }
        }
        chooseButton.addEventListener('click', async () => {
            try {
                chooseButton.disabled = true
                const handle = await chooseLocalSyncDirectory()
                let duplicate = false
                for (const entry of state.directories) {
                    if (entry && entry.handle && typeof handle.isSameEntry === 'function' && await handle.isSameEntry(entry.handle)) {
                        duplicate = true
                        break
                    }
                }
                if (duplicate) {
                    setStatus('这个目录已经添加过了，请直接点击“手动扫描”', 'warn')
                    return
                }
                state.directories.unshift({ handle: handle, name: String(handle.name || '本地目录') })
                state.matches = []; state.records = []
                clearLocalSyncScan().catch(() => {})
                await saveLocalSyncDirectoryHandles(state.directories)
                renderDirectories(); render(); updateButtons()
                setStatus('已添加目录：' + (handle.name || '本地目录') + '，当前为最高优先级。请点击“手动扫描”。', 'ok')
            } catch (error) { setStatus(error && error.message || String(error || '选择目录失败'), 'error') }
            finally { chooseButton.disabled = false; updateButtons() }
        })
        rescanButton.addEventListener('click', () => state.scanAndRender())
        targetInput.addEventListener('change', () => {
            if (!saveLocalSyncTargetCid(targetInput.value)) { targetInput.value = getLocalSyncTargetCid(); setStatus('目标CID可留空自动选择，或填写已有目录的非零CID；根目录不允许作为同步目标', 'error') }
        })
        syncSelected.addEventListener('click', () => syncItems(state.matches.filter(item => item.selected && !item.exists && !isItemExcluded(item))))
        syncAll.addEventListener('click', () => syncItems(getPending()))
        const refreshSyncTask = async (autoResume, savedState) => {
            if (state.syncing || state.taskLoading) return
            state.taskLoading = true
            updateButtons()
            state.setStatusCurrent('正在刷新同步任务…', 'warn')
            try {
                const [handles, task, scan] = savedState || await Promise.all([loadLocalSyncDirectoryHandles(), loadLocalSyncTask(), loadLocalSyncScan()])
                if (!state.directories.length) {
                    state.directories = (Array.isArray(handles) ? handles : []).map(handle => ({
                        handle: handle,
                        name: String(handle && handle.name || '本地目录')
                    }))
                }
                renderDirectories()
                if (autoResume) {
                    state.syncTask = task?.items?.length ? task : null
                    state.matches = state.syncTask ? restoreLocalSyncTask(task) : restoreLocalSyncScan(scan).matches
                    state.records = state.matches.map(item => item.record)
                    if (!targetInput.value && task?.targetCid) targetInput.value = String(task.targetCid)
                    state.renderCurrent()
                    state.setStatusCurrent('已恢复上次列表；点击“刷新同步状态”核对网盘，点击同步后自动上传', 'warn')
                    return
                }
                if (!task || !Array.isArray(task.items) || !task.items.length) {
                    state.syncTask = null
                    if (scan && Array.isArray(scan.matches) && scan.matches.length) {
                        const hydratedScan = await hydrateLocalSyncTask({ items: scan.matches }, state.directories, !autoResume)
                        state.records = hydratedScan.map(item => item.record)
                        state.matches = await find115LocalSyncMatches(state.records, (done, total, code, error) => {
                            state.setStatusCurrent('正在刷新115状态：' + done + '/' + total + '（' + code + '）' + (error ? '\n' + (error.message || '查询失败') : ''), error ? 'error' : 'warn')
                        }, targetInput.value)
                        saveLocalSyncScan(createLocalSyncScan(state.records, state.matches)).catch(() => {})
                        state.renderCurrent()
                        state.setStatusCurrent('已恢复扫描列表并刷新115状态；没有正在执行的上传任务', 'ok')
                        return
                    }
                    state.renderCurrent()
                    state.setStatusCurrent(state.directories.length
                        ? '已记住 ' + state.directories.length + ' 个目录；当前没有未完成同步任务'
                        : '当前没有未完成同步任务，请添加本地目录并手动扫描', 'ok')
                    return
                }
                state.syncTask = task
                if (!targetInput.value && task.targetCid) targetInput.value = String(task.targetCid)
                const restored = await hydrateLocalSyncTask(task, state.directories, !autoResume)
                state.matches = restored
                state.records = restored.map(item => item.record)
                state.renderCurrent()
                const pending = getPending().filter(item => (task.items || []).some(saved => saved && saved.key === getLocalSyncRecordKey(item.record)))
                if (!pending.length) {
                    await clearLocalSyncTask()
                    state.syncTask = null
                    state.setStatusCurrent('同步任务已刷新：没有需要同步的文件；可缩小此面板', 'ok')
                    return
                }
                const blockedByPermission = pending.some(item => item.localFileUnavailable)
                state.setStatusCurrent(blockedByPermission
                        ? '已恢复上次同步任务，但本地目录权限需要确认；点击“刷新同步状态”继续'
                        : '已恢复上次同步任务：有 ' + pending.length + ' 个文件待同步；点击“同步全部待同步”继续', 'warn')
            } catch (error) {
                state.setStatusCurrent('刷新同步任务失败：' + (error && error.message || String(error || '未知错误')), 'error')
            } finally {
                state.taskLoading = false
                updateButtons()
                state.renderCurrent()
            }
        }
        state.refreshSyncTask = refreshSyncTask
        refreshTaskButton.addEventListener('click', () => refreshSyncTask(false))
        stopAllButton.addEventListener('click', stopAllSync)
        forceLeaseButton.addEventListener('click', forceTakeOverSyncLease)
        state.loadSavedState = () => {
            if (state.taskLoadStarted) return
            state.taskLoadStarted = true
            return loadLocalSyncDirectoryHandles().then(handles => {
                if (!state.directories.length) {
                    state.directories = (Array.isArray(handles) ? handles : []).map(handle => ({
                        handle: handle,
                        name: String(handle && handle.name || '本地目录')
                    }))
                }
                renderDirectories()
                updateButtons()
                state.renderCurrent()
                return Promise.all([handles, loadLocalSyncTask(), loadLocalSyncScan()])
            }).then(([handles, task, scan]) => {
                if ((task && Array.isArray(task.items) && task.items.length)
                    || (scan && Array.isArray(scan.matches) && scan.matches.length)) return refreshSyncTask(true, [handles, task, scan])
                if (state.directories.length && !state.syncing) state.setStatusCurrent('已记住 ' + state.directories.length + ' 个目录，请点击“手动扫描”', 'warn')
            }).catch(error => {
                state.setStatusCurrent('读取本地同步任务失败：' + (error && error.message || String(error || '未知错误')), 'error')
            })
        }
        renderDirectories()
        updateButtons()
        return card
    }

    function cleanup115LocalSyncUi(keepCard, keepToggle) {
        document.querySelectorAll('#av-restore-btn, #av-main-panel, #missav-115-cloud-card, #missav-115-local-sync-card, #missav-115-local-sync-toggle').forEach(item => {
            if (item !== keepCard && item !== keepToggle) item.remove()
        })
    }

    function ensure115LocalSyncCard() {
        if (!is115UserPage() || !document.documentElement) return
        const cards = Array.from(document.querySelectorAll('#missav-115-local-sync-card'))
        const toggles = Array.from(document.querySelectorAll('#missav-115-local-sync-toggle'))
        cards.slice(1).forEach(item => item.remove())
        toggles.slice(1).forEach(item => item.remove())
        const keepToggle = toggles[0] || null
        const keepCard = cards[0] || null
        if (cards[0] && toggles[0]) {
            // 兼容已经在页面中运行的旧版本：旧版本会在展开后把按钮隐藏，且按钮本身没有收起逻辑。
            const toggle = toggles[0]
            const card = cards[0]
            if (toggle.dataset.missavToggleGuard !== '1') {
                toggle.classList.remove('hidden')
                toggle.setAttribute('aria-expanded', String(!card.classList.contains('hidden')))
                toggle.addEventListener('click', event => {
                    event.preventDefault()
                    event.stopImmediatePropagation()
                    if (toggle.dataset.dragMoved === '1') return
                    const open = card.classList.contains('hidden')
                    card.classList.toggle('hidden', !open)
                    toggle.setAttribute('aria-expanded', String(open))
                    if (open) localSyncState?.renderCurrent?.()
                    if (open) localSyncState?.loadSavedState?.()
                }, true)
                toggle.dataset.missavToggleGuard = '1'
            }
            return
        }
        cleanup115LocalSyncUi(keepCard, keepToggle)
        cards.forEach(item => item.remove())
        toggles.forEach(item => item.remove())
        create115LocalSyncElement(localSyncState)
    }

    function schedule115LocalSyncEnsure() {
        if (localSyncEnsureTimer) return
        localSyncEnsureTimer = setTimeout(() => {
            localSyncEnsureTimer = null
            ensure115LocalSyncCard()
        }, 100)
    }

    function install115LocalSyncLifecycle() {
        if (!is115UserPage() || !document.documentElement) return
        ensure115LocalSyncCard()
        if (localSyncEnsureObserver) return
        localSyncEnsureObserver = new MutationObserver(records => {
            const card = document.getElementById('missav-115-local-sync-card')
            const toggle = document.getElementById('missav-115-local-sync-toggle')
            if (!card || !toggle || records.some(record => Array.from(record.addedNodes).some(node =>
                node.id === 'missav-115-local-sync-card' || node.id === 'missav-115-local-sync-toggle'
            ))) schedule115LocalSyncEnsure()
        })
        localSyncEnsureObserver.observe(document.documentElement, { childList: true, subtree: true })
        window.addEventListener('popstate', schedule115LocalSyncEnsure)
        if (!localSyncEnsureInterval) {
            localSyncEnsureInterval = setInterval(() => ensure115LocalSyncCard(), 1200)
        }
    }

    function ensure115CloudStyles() {
        if (document.getElementById('missav-115-cloud-styles')) return
        const style = document.createElement('style')
        style.id = 'missav-115-cloud-styles'
        style.textContent = [
            '#missav-115-cloud-card{position:fixed;top:16px;left:16px;z-index:2147483645;width:310px;height:800px;min-width:260px;min-height:180px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);resize:both;overflow:auto;box-sizing:border-box;padding:12px;border:1px solid #f59e0b;border-radius:10px;background:linear-gradient(145deg,#251b0b,#171923);color:#f8fafc;font:13px/1.45 Arial,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.35);}',
            '.missav-115-cloud-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;}',
            '.missav-115-cloud-title{font-weight:800;color:#fde68a;}',
            '.missav-115-cloud-close{border:0;background:transparent;color:#cbd5e1;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;}',
            '.missav-115-cloud-status{color:#cbd5e1;font-size:12px;}',
            '.missav-115-cloud-status.loading{color:#93c5fd;}',
            '.missav-115-cloud-status.found{color:#86efac;}',
            '.missav-115-cloud-status.empty{color:#fcd34d;}',
            '.missav-115-cloud-status.error{color:#fca5a5;}',
            '.missav-115-cloud-list{display:flex;flex-direction:column;gap:7px;margin-top:9px;max-height:360px;overflow:auto;}',
            '.missav-115-cloud-item{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid rgba(245,158,11,.35);border-radius:7px;background:rgba(15,23,42,.72);}',
            '.missav-115-cloud-file{min-width:0;flex:1;}',
            '.missav-115-cloud-name{color:#f8fafc;word-break:break-word;font-size:12px;}',
            '.missav-115-cloud-meta{margin-top:3px;color:#a5b4fc;font-size:10px;word-break:break-word;}',
            '.missav-115-cloud-download-error{padding:10px 0 2px;color:#fca5a5;font-size:12px;line-height:1.5;}',
            '.missav-115-cloud-actions{display:flex;flex:0 0 auto;gap:4px;align-items:center;}',
            '.missav-115-cloud-play,.missav-115-cloud-folder{min-height:28px;padding:0 8px;border:0;border-radius:5px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;}',
            '.missav-115-cloud-play{background:#fbbf24;color:#1f2937;}',
            '.missav-115-cloud-folder{background:#60a5fa;color:#082f49;}',
            '.missav-115-cloud-play:hover,.missav-115-cloud-folder:hover{filter:brightness(1.08);}',
            '.missav-115-cloud-more{display:none;margin:8px auto 0;min-height:28px;padding:0 12px;border:1px solid #fbbf24;border-radius:5px;background:transparent;color:#fde68a;font-size:12px;cursor:pointer;}',
            '@media(max-width:560px){#missav-115-cloud-card{top:10px;left:10px;width:calc(100vw - 20px);}.missav-115-cloud-list{max-height:260px;}}'
        ].join('\n')
        document.head.appendChild(style)
    }

    const MISSAV_115_CARD_WIDTH_KEY = 'missav-115-cloud-card-width'
    const MISSAV_115_CARD_HEIGHT_KEY = 'missav-115-cloud-card-height-v3'
    const MISSAV_115_CARD_DEFAULT_WIDTH = 310
    const MISSAV_115_CARD_DEFAULT_HEIGHT = 800

    function read115CardSize(key, fallback, min, max) {
        let value
        try {
            value = typeof GM_getValue === 'function'
                ? GM_getValue(key, fallback)
                : localStorage.getItem(key)
        } catch (error) {
            value = fallback
        }
        const numeric = Number(value)
        return Number.isFinite(numeric) ? Math.max(min, Math.min(max, Math.round(numeric))) : fallback
    }

    function save115CardSize(card) {
        if (!card) return
        const rect = card.getBoundingClientRect()
        const width = Math.round(rect.width)
        const height = Math.round(rect.height)
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(MISSAV_115_CARD_WIDTH_KEY, width)
                GM_setValue(MISSAV_115_CARD_HEIGHT_KEY, height)
            } else {
                localStorage.setItem(MISSAV_115_CARD_WIDTH_KEY, String(width))
                localStorage.setItem(MISSAV_115_CARD_HEIGHT_KEY, String(height))
            }
        } catch (error) {
            // 某些脚本管理器禁用存储时，卡片仍应保持可用。
        }
    }

    function restore115CardSize(card) {
        if (!card) return
        const width = read115CardSize(MISSAV_115_CARD_WIDTH_KEY, MISSAV_115_CARD_DEFAULT_WIDTH, 260, 900)
        const height = read115CardSize(MISSAV_115_CARD_HEIGHT_KEY, MISSAV_115_CARD_DEFAULT_HEIGHT, 180, 900)
        card.style.width = width + 'px'
        card.style.height = height + 'px'

        let saveTimer = null
        const scheduleSave = () => {
            clearTimeout(saveTimer)
            saveTimer = setTimeout(() => save115CardSize(card), 250)
        }
        if (typeof ResizeObserver === 'function') {
            const observer = new ResizeObserver(scheduleSave)
            observer.observe(card)
            card._missav115ResizeObserver = observer
        } else {
            card.addEventListener('mouseup', scheduleSave)
            card.addEventListener('touchend', scheduleSave)
        }
    }

    function get115CloudDownloadArea(card) {
        return card && card.querySelector('.missav-115-cloud-download')
    }

    function attachVideoDownloadTo115Card(card, fileInfo) {
        const area = get115CloudDownloadArea(card)
        if (!area) return false
        area.replaceChildren(createUrlElement(fileInfo))
        return true
    }

    function showVideoDownloadErrorOn115Card(card, error) {
        const area = get115CloudDownloadArea(card)
        if (!area) return false
        const errorTip = document.createElement('div')
        errorTip.className = 'missav-115-cloud-download-error'
        errorTip.textContent = '最高分辨率视频列表获取失败：' + ((error && error.message) || error || '未知错误')
        area.replaceChildren(errorTip)
        return true
    }

    function create115CloudSearchElement(code) {
        const keys = get115SearchKeywords(code)
        ensure115CloudStyles()
        const card = document.createElement('section')
        card.id = 'missav-115-cloud-card'
        const head = document.createElement('div')
        head.className = 'missav-115-cloud-head'
        const title = document.createElement('div')
        title.className = 'missav-115-cloud-title'
        title.textContent = '115 · ' + (keys.display || '未识别番号')
        head.appendChild(title)
        const close = document.createElement('button')
        close.className = 'missav-115-cloud-close'
        close.type = 'button'
        close.textContent = '×'
        close.title = '关闭提示'
        close.addEventListener('click', () => card.remove())
        head.appendChild(close)
        card.appendChild(head)

        const status = document.createElement('div')
        status.className = 'missav-115-cloud-status loading'
        status.textContent = keys.exact ? '正在查询 ' + keys.exact + '…' : '等待有效番号…'
        card.appendChild(status)
        const list = document.createElement('div')
        list.className = 'missav-115-cloud-list'
        card.appendChild(list)

        const more = document.createElement('button')
        more.className = 'missav-115-cloud-more'
        more.type = 'button'
        more.textContent = '加载更多'
        card.appendChild(more)

        const downloadArea = document.createElement('div')
        downloadArea.className = 'missav-115-cloud-download'
        card.appendChild(downloadArea)
        document.body.appendChild(card)
        restore115CardSize(card)

        if (!keys.exact) {
            status.className = 'missav-115-cloud-status empty'
            status.textContent = '未查询：当前页面没有识别到有效番号'
            return card
        }

        let expanded = false
        search115CloudByPriority(keys, () => {
            status.textContent = '精确番号无结果，正在查询 ' + keys.fallback + '…'
        }).then(result => {
            const items = result.items
            const keyword = result.keyword
            list.replaceChildren()
            if (!items.length) {
                status.className = 'missav-115-cloud-status empty'
                status.textContent = '未找到「' + keys.display + '」'
                more.style.display = 'none'
                return
            }
            status.className = 'missav-115-cloud-status found'
            status.textContent = '已找到 ' + items.length + ' 个'
            const renderItems = () => {
                list.replaceChildren()
                const visibleItems = expanded ? items : items.slice(0, 3)
                visibleItems.forEach(item => {
                    const row = document.createElement('div')
                    row.className = 'missav-115-cloud-item'
                    const info = document.createElement('div')
                    info.className = 'missav-115-cloud-file'
                    const name = document.createElement('div')
                    name.className = 'missav-115-cloud-name'
                    name.textContent = item.name
                    name.title = item.name
                    info.appendChild(name)
                    const meta = document.createElement('div')
                    meta.className = 'missav-115-cloud-meta'
                    meta.textContent = format115FileSize(item.sizeBytes) + (item.path ? ' · ' + item.path : '')
                    info.appendChild(meta)
                    row.appendChild(info)
                    const actions = document.createElement('div')
                    actions.className = 'missav-115-cloud-actions'
                    const play = document.createElement('button')
                    play.className = 'missav-115-cloud-play'
                    play.type = 'button'
                    play.textContent = '播放'
                    play.addEventListener('click', () => open115VideoFile(item, keyword))
                    actions.appendChild(play)
                    const folder = document.createElement('button')
                    folder.className = 'missav-115-cloud-folder'
                    folder.type = 'button'
                    folder.textContent = '文件夹'
                    folder.title = item.parentCid ? '打开视频所在文件夹' : '未返回目录编号，将打开 115 搜索页'
                    folder.addEventListener('click', () => open115ParentFolder(item, keyword))
                    actions.appendChild(folder)
                    row.appendChild(actions)
                    list.appendChild(row)
                })
                if (items.length > 3) {
                    more.style.display = 'inline-flex'
                    more.textContent = expanded ? '收起' : '加载更多'
                } else {
                    more.style.display = 'none'
                }
            }
            more.onclick = () => {
                expanded = !expanded
                renderItems()
            }
            renderItems()
        }).catch(error => {
            list.replaceChildren()
            more.style.display = 'none'
            const type = error && error.type
            status.className = 'missav-115-cloud-status error'
            status.textContent = type === 'auth'
                ? '未查询：当前浏览器未登录 115，或登录状态已失效'
                : type === 'unsupported'
                    ? '查询失败：脚本缺少跨域请求权限'
                    : '查询失败：' + ((error && error.message) || '115 接口暂时不可用')
        })
        return card
    }

    function generateSafeFileName(selector) {
        let elements = document.querySelectorAll(selector)
        let combinedText = Array.from(elements)
            .map(element => element.textContent.trim())
            .join(' ')

        // 移除无效字符，确保文件名安全
        let safeFileName = combinedText.replace(/[\\/:*?"<>|]/g, '').substring(0, 100) // 限制文件名长度为100字符
        return safeFileName
    }
    function decodePackedString(value) {
        return String(value || '')
            .replace(/\\(['\\])/g, '$1')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\r')
    }

    // 解压页面常见的 Dean Edwards packed eval，只做字符串替换，不执行页面代码。
    function decodePackedPlayerScripts(text) {
        const decoded = []
        const packedRe = /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\(\s*'((?:\\.|[^'])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'])*)'\.split\('\|'\)/g
        let match
        while ((match = packedRe.exec(String(text || '')))) {
            let source = decodePackedString(match[1])
            const count = Number(match[3])
            const dictionary = decodePackedString(match[4]).split('|')
            for (let index = count - 1; index >= 0; index--) {
                const word = dictionary[index]
                if (!word) continue
                source = source.replace(new RegExp('\\b' + index.toString(36) + '\\b', 'g'), word)
            }
            decoded.push(source)
        }
        return decoded
    }

    // 按播放器源提取视频 UUID，不再从整页广告 iframe 中盲取第一个 UUID。
    function extractVideoUuid() {
        const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
        const uuidGlobalRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
        const scripts = Array.from(document.querySelectorAll('script'))
        const mediaTexts = []
        const addMediaText = value => {
            const text = String(value || '')
            if (!text || !/(?:surrit|m3u8|playlist|source\d{3,4})/i.test(text)) return
            mediaTexts.push(text)
            decodePackedPlayerScripts(text).forEach(decoded => mediaTexts.push(decoded))
        }
        scripts.forEach(script => addMediaText(script.textContent || ''))

        // 页面播放器已经初始化时，直接读取其实际源，优先级最高。
        const runtimeSources = [
            typeof unsafeWindow !== 'undefined' && unsafeWindow.hls && unsafeWindow.hls.url,
            typeof unsafeWindow !== 'undefined' && unsafeWindow.player && unsafeWindow.player.source,
            document.querySelector('video') && document.querySelector('video').src
        ]
        runtimeSources.forEach(addMediaText)

        for (const text of mediaTexts) {
            const direct = text.match(/https?:\/\/[^\s'"\\]+/i)
            if (direct && /(?:surrit|m3u8|playlist)/i.test(direct[0])) {
                const match = direct[0].match(uuidRe)
                if (match) return match[0]
            }
            const matches = text.match(uuidGlobalRe)
            if (matches && matches.length) return matches[matches.length - 1]
        }
        return null
    }

    // 从任意文本里提取完整 m3u8 URL（含 query）。packed 脚本常把斜杠写成 \/。
    function collectM3u8Urls(texts) {
        const re = /https?:\/\/[^\s'"<>\\)]+?\.m3u8(?:[^\s'"<>\\)]*)?/gi
        const found = []
        const seen = new Set()
        for (const item of (Array.isArray(texts) ? texts : [texts])) {
            const text = String(item || '').replace(/\\\//g, '/').replace(/&amp;/g, '&')
            let match
            re.lastIndex = 0
            while ((match = re.exec(text))) {
                const url = match[0].replace(/[),;]+$/, '')
                if (seen.has(url)) continue
                seen.add(url)
                found.push(url)
            }
        }
        return found
    }

    // 播放列表地址以「播放器实际用的源」为准，不再写死 CDN 域名。
    // 站点换 CDN 时播放器照常播，写死域名的旧逻辑却会一直敲旧门（403）。
    function extractVideoPlaylistCandidates(uuid) {
        const texts = []
        const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : null
        const video = document.querySelector('video')
        let playerSource = null
        try {
            playerSource = win && win.player && typeof win.player.src === 'function' ? win.player.src() : null
        } catch (_) {}
        const runtimeSources = [
            win && win.hls && win.hls.url,
            win && win.player && win.player.source,
            playerSource,
            video && video.currentSrc,
            video && video.src
        ]
        runtimeSources.forEach(value => { if (value) texts.push(String(value)) })
        // 浏览器真实发起过的 m3u8 请求最可靠，不受播放器初始化方式影响。
        try {
            if (typeof performance !== 'undefined' && performance.getEntriesByType) {
                performance.getEntriesByType('resource').forEach(entry => {
                    if (entry && /\.m3u8/i.test(entry.name || '')) texts.push(entry.name)
                })
            }
        } catch (_) {}
        Array.from(document.querySelectorAll('source')).forEach(source => {
            if (source && source.src) texts.push(source.src)
        })
        Array.from(document.querySelectorAll('script')).forEach(script => {
            const text = (script && (script.textContent || script.innerHTML)) || ''
            if (!text) return
            texts.push(text)
            decodePackedPlayerScripts(text).forEach(decoded => texts.push(decoded))
        })

        const scored = collectM3u8Urls(texts).map(url => ({
            url: url,
            score: (uuid && url.indexOf(uuid) >= 0 ? 100 : 0) +
                (/\/playlist\.m3u8/i.test(url) ? 10 : 0)
        }))
        scored.sort((a, b) => b.score - a.score)
        const candidates = scored.map(item => item.url)
        const fallback = 'https://surrit.com/' + uuid + '/playlist.m3u8'
        if (uuid && candidates.indexOf(fallback) < 0) candidates.push(fallback)
        return candidates
    }

    // window.load 时个别播放器还没把 m3u8 写进 performance；只拿到兜底地址时再等一轮。
    function resolveVideoPlaylistCandidates(uuid) {
        const fallback = 'https://surrit.com/' + uuid + '/playlist.m3u8'
        const first = extractVideoPlaylistCandidates(uuid)
        if (first.some(url => url !== fallback)) return Promise.resolve(first)
        return new Promise(resolve => {
            setTimeout(() => {
                const second = extractVideoPlaylistCandidates(uuid)
                const merged = []
                second.concat(first).forEach(url => {
                    if (url !== fallback && merged.indexOf(url) < 0) merged.push(url)
                })
                if (merged.length) console.log('[MissAV 下载] 延迟捕获到播放列表：' + merged.length + ' 个')
                merged.push(fallback)
                resolve(merged)
            }, 1500)
        })
    }

    function parseM3u8Attributes(line) {
        const attrs = {}
        const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/gi
        let match
        while ((match = re.exec(line))) {
            attrs[match[1].toUpperCase()] = match[2].replace(/^"|"$/g, '')
        }
        return attrs
    }

    // HLS 的 CODECS 形如 "avc1.640028,mp4a.40.2"。
    // friendly: true=115 可直放 / false=需转码 / null=信息不足，不妄下结论。
    function classifyM3u8Codecs(codecs) {
        const value = String(codecs || '').trim().toLowerCase()
        if (!value) return { video: '', audio: '', friendly: null, label: '编码未知', issues: [] }
        const items = value.split(',').map(item => item.trim()).filter(Boolean)
        const issues = []
        let video = ''
        let audio = ''
        for (const item of items) {
            const parts = item.split('.')
            const fourcc = parts[0]
            if (/^(avc1|avc3|hvc1|hev1|av01|vp09|dvh1|dva1|dvhe|dvav)$/.test(fourcc)) {
                if (!video) video = fourcc
            } else if (/^(mp4a|ac-3|ec-3|opus|alac|flac|dtsc|dtsh|dtsl)$/.test(fourcc)) {
                if (!audio) audio = fourcc
                if (fourcc === 'mp4a' && parts[2] && !/^(2|5|29)$/.test(parts[2])) {
                    issues.push('音频 mp4a.' + parts[2] + ' 非 AAC-LC/HE-AAC')
                }
                if (fourcc !== 'mp4a') issues.push('音频编码 ' + fourcc.toUpperCase() + ' 非 AAC')
            }
        }
        const profileHex = value.match(/^avc[13]\.([0-9a-f]{2})/i)
        if (profileHex && parseInt(profileHex[1], 16) >= 110) {
            issues.push('H.264 High10/4:2:2 位深或色度采样，115 在线预览常需转码')
        }
        if (video && !/^(avc1|avc3)$/.test(video)) {
            issues.push('视频编码 ' + video.toUpperCase() + ' 非 H.264')
        }
        const videoName = /^(hvc1|hev1)$/.test(video) ? 'H.265'
            : /^(dvh1|dva1|dvhe|dvav)$/.test(video) ? '杜比视界'
            : video === 'av01' ? 'AV1'
            : video === 'vp09' ? 'VP9'
            : /^(avc1|avc3)$/.test(video) ? 'H.264'
            : (video ? video.toUpperCase() : '未知')
        const friendly = issues.length ? false : (video ? true : null)
        const label = videoName + (audio ? ' + ' + (audio === 'mp4a' ? 'AAC' : audio.toUpperCase()) : '') +
            (friendly === false ? '（115 需转码）' : friendly === true ? '（115 可直放）' : '（编码未知）')
        return { video: video, audio: audio, friendly: friendly, label: label, issues: issues }
    }

    function qualityFromText(text) {
        const value = String(text || '')
        if (/\b4K\b/i.test(value)) return 2160
        const match = value.match(/\b(4320|2160|1440|1080|900|720|576|540|480|360|240)\s*P?\b/i)
        return match ? Number(match[1]) : 0
    }

    function resolvePlaylistUrl(rawUrl, baseUrl) {
        try {
            return new URL(rawUrl, baseUrl).href
        } catch (error) {
            return null
        }
    }

    function parseM3u8ByteRange(value, fallbackStart) {
        const match = String(value || '').replace(/^"|"$/g, '').match(/^(\d+)(?:@(\d+))?$/)
        if (!match) return null
        const length = Number(match[1])
        const start = match[2] === undefined ? Number(fallbackStart || 0) : Number(match[2])
        if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(start) || start < 0) return null
        return { start: start, end: start + length - 1 }
    }

    function stableVideoSegmentUrl(url) {
        try {
            const parsed = new URL(url)
            return parsed.origin + parsed.pathname
        } catch (error) {
            return String(url || '').split('?')[0]
        }
    }

    // 换签时 CDN 可能连路径一起换（签名写在路径里）。只要分片数量、字节范围与文件名序列
    // 保持一致，就说明时间轴没变；缓存按 index 存，替换 URL 是安全的。
    function segmentBasename(url) {
        try {
            const pathname = new URL(url).pathname
            return pathname.split('/').pop() || pathname
        } catch (error) {
            return String(url || '').split('?')[0].split('/').pop() || ''
        }
    }

    function mergeRefreshedSegmentUrls(currentSegments, freshSegments) {
        const current = Array.isArray(currentSegments) ? currentSegments : []
        const fresh = Array.isArray(freshSegments) ? freshSegments : []
        if (!current.length || fresh.length !== current.length) return null
        const sameRange = (left, right) =>
            (Number.isFinite(left) ? left : -1) === (Number.isFinite(right) ? right : -1)
        let strict = true
        for (let i = 0; i < current.length; i++) {
            const oldItem = current[i]
            const newItem = fresh[i]
            if (!oldItem || !newItem || !newItem.url) return null
            // 字节范围不同 = 时间轴不同，无论 URL 怎么变都拒绝，防止新时间轴套旧缓存。
            if (!sameRange(oldItem.rangeStart, newItem.rangeStart) ||
                !sameRange(oldItem.rangeEnd, newItem.rangeEnd)) return null
            if (stableVideoSegmentUrl(oldItem.url) !== stableVideoSegmentUrl(newItem.url)) strict = false
        }
        if (!strict) {
            const allRanged = current.every(item => Number.isFinite(item && item.rangeStart))
            const sameNames = current.every((item, i) =>
                segmentBasename(item.url) === segmentBasename(fresh[i].url))
            if (!allRanged && !sameNames) return null
        }
        const urls = []
        let changed = 0
        for (let i = 0; i < current.length; i++) {
            urls.push(fresh[i].url)
            if (fresh[i].url !== current[i].url) changed++
        }
        return { urls: urls, changed: changed, mode: strict ? 'strict' : 'loose' }
    }

    // 分片 URL 通常带时效签名，长时间下载后旧签名会返回 403；重新拉取播放列表即可换签。
    function createVideoPlaylistRefresher(fileInfo, runtime) {
        let inflight = null
        let lastAttemptAt = 0
        let lastSuccessAt = Date.now()
        return async function refreshPlaylist(force) {
            const now = Date.now()
            // 同一轮刷新合并为一次请求：4 路并发同时遇到 403 时只回源一次。
            if (inflight) return inflight
            // 403 触发的强制刷新不能被 8 秒/8 分钟节流挡掉，否则永远拿同一个过期地址重试。
            if (!force && now - lastAttemptAt < VIDEO_PLAYLIST_REFRESH_MIN_GAP) return { refreshed: false, changed: 0 }
            if (!force && now - lastSuccessAt < VIDEO_PLAYLIST_REFRESH_INTERVAL) return { refreshed: false, changed: 0 }
            if (force && now - lastAttemptAt < VIDEO_PLAYLIST_FORCE_MIN_GAP) {
                return { refreshed: false, changed: 0, throttled: true }
            }
            lastAttemptAt = now
            const signal = runtime && runtime.controller ? runtime.controller.signal : undefined
            inflight = (async () => {
                const text = await fetchVideoList(fileInfo.url, signal)
                const fresh = parseM3u8Segments(text, fileInfo.url)
                const merged = mergeRefreshedSegmentUrls(fileInfo.segments, fresh)
                if (!merged) throw new Error('播放列表结构/时间轴已变化，无法安全刷新分片地址')
                for (let i = 0; i < merged.urls.length; i++) {
                    fileInfo.segments[i].url = merged.urls[i]
                }
                lastSuccessAt = Date.now()
                console.log('[MissAV 下载] 播放列表已刷新：' + merged.urls.length +
                    ' 个分片，地址变更 ' + merged.changed + ' 个，模式 ' + merged.mode)
                return { refreshed: true, changed: merged.changed, mode: merged.mode }
            })().finally(() => { inflight = null })
            return inflight
        }
    }

    function hashVideoText(value) {
        let hash = 2166136261
        for (let i = 0; i < value.length; i++) {
            hash ^= value.charCodeAt(i)
            hash = Math.imul(hash, 16777619)
        }
        return (hash >>> 0).toString(16)
    }

    function videoSegmentSignature(segments) {
        const text = (segments || []).map(segment => [
            stableVideoSegmentUrl(segment.url),
            Number.isFinite(segment.rangeStart) ? segment.rangeStart : '',
            Number.isFinite(segment.rangeEnd) ? segment.rangeEnd : ''
        ].join('|')).join('\n')
        return hashVideoText(text)
    }

    function parseM3u8Variants(text, baseUrl) {
        const lines = String(text || '').split(/\r?\n/)
        const variants = []
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim()
            if (!line.startsWith('#EXT-X-STREAM-INF:')) continue
            const attrs = parseM3u8Attributes(line.substring('#EXT-X-STREAM-INF:'.length))
            let rawUrl = ''
            for (let j = i + 1; j < lines.length; j++) {
                const candidate = lines[j].trim()
                if (candidate && !candidate.startsWith('#')) {
                    rawUrl = candidate
                    break
                }
            }
            const playlistUrl = resolvePlaylistUrl(rawUrl, baseUrl)
            if (!playlistUrl) continue
            const resolution = (attrs.RESOLUTION || '').match(/(\d+)\s*x\s*(\d+)/i)
            const width = resolution ? Number(resolution[1]) : 0
            const height = resolution ? Number(resolution[2]) : qualityFromText(rawUrl)
            const codecs = attrs.CODECS || ''
            variants.push({
                url: playlistUrl,
                width: width,
                height: height,
                bandwidth: Number(attrs.BANDWIDTH || 0),
                display: height ? height + 'p' : '未知清晰度',
                codecs: codecs,
                codecInfo: classifyM3u8Codecs(codecs)
            })
        }
        if (variants.length) return variants

        // 兼容原脚本使用的“360p/playlist.m3u8”这类无 EXT-X-STREAM-INF 的主列表。
        return lines
            .map(line => line.trim())
            .filter(line => line && !line.startsWith('#') && /\.m3u8(?:[?#].*)?$/i.test(line))
            .map(rawUrl => {
                const playlistUrl = resolvePlaylistUrl(rawUrl, baseUrl)
                const height = qualityFromText(rawUrl)
                return playlistUrl ? {
                    url: playlistUrl,
                    width: 0,
                    height: height,
                    bandwidth: 0,
                    display: height ? height + 'p' : rawUrl.split('/')[0],
                    codecs: '',
                    codecInfo: classifyM3u8Codecs('')
                } : null
            })
            .filter(Boolean)
    }

    function orderM3u8Variants(variants) {
        const compareByResolution = (a, b) => {
            return (b.height - a.height) ||
                (b.width - a.width) ||
                (b.bandwidth - a.bandwidth) ||
                (Number(Boolean(b.codecInfo && b.codecInfo.friendly)) - Number(Boolean(a.codecInfo && a.codecInfo.friendly)))
        }
        return variants.slice().sort(compareByResolution)
    }

    function parseM3u8Segments(text, baseUrl) {
        const segments = []
        let pendingByteRange = null
        let pendingDuration = null
        let pendingDiscontinuity = false
        let lastMapKey = ''
        const lastRangeEndByUrl = new Map()
        String(text || '').split(/\r?\n/).forEach(line => {
            const trimmed = line.trim()
            if (!trimmed) return
            if (trimmed.startsWith('#EXT-X-MAP:')) {
                const attrs = parseM3u8Attributes(trimmed.substring('#EXT-X-MAP:'.length))
                const initUrl = resolvePlaylistUrl(attrs.URI, baseUrl)
                if (initUrl) {
                    const range = attrs.BYTERANGE
                        ? parseM3u8ByteRange(attrs.BYTERANGE, lastRangeEndByUrl.get(initUrl) || 0)
                        : null
                    const mapKey = initUrl + '|' + (range ? range.start + '-' + range.end : '')
                    if (mapKey !== lastMapKey) {
                        segments.push({
                            index: segments.length,
                            url: initUrl,
                            rangeStart: range ? range.start : undefined,
                            rangeEnd: range ? range.end : undefined,
                            isInit: true
                        })
                        lastMapKey = mapKey
                    }
                    if (range) lastRangeEndByUrl.set(initUrl, range.end + 1)
                }
                return
            }
            if (trimmed.startsWith('#EXT-X-BYTERANGE:')) {
                pendingByteRange = trimmed.substring('#EXT-X-BYTERANGE:'.length).trim()
                return
            }
            if (trimmed.startsWith('#EXTINF:')) {
                const duration = Number(trimmed.substring('#EXTINF:'.length).split(',')[0])
                pendingDuration = Number.isFinite(duration) ? duration : null
                return
            }
            if (trimmed.startsWith('#EXT-X-DISCONTINUITY')) {
                pendingDiscontinuity = true
                return
            }
            if (trimmed.startsWith('#')) return
            const segmentUrl = resolvePlaylistUrl(trimmed, baseUrl)
            if (!segmentUrl) return
            const range = pendingByteRange
                ? parseM3u8ByteRange(pendingByteRange, lastRangeEndByUrl.get(segmentUrl) || 0)
                : null
            segments.push({
                index: segments.length,
                url: segmentUrl,
                rangeStart: range ? range.start : undefined,
                rangeEnd: range ? range.end : undefined,
                duration: pendingDuration,
                discontinuityBefore: pendingDiscontinuity
            })
            if (range) lastRangeEndByUrl.set(segmentUrl, range.end + 1)
            pendingByteRange = null
            pendingDuration = null
            pendingDiscontinuity = false
        })
        return segments
    }

    function videoSegmentPathKey(segment) {
        return [segmentBasename(segment.url), segment.rangeStart ?? '', segment.rangeEnd ?? ''].join('|')
    }

    function matchingVideoSegmentPath(left, right) {
        if (!left || !right || videoSegmentPathKey(left) !== videoSegmentPathKey(right)) return false
        const rangeMatches = (a, b) => (Number.isFinite(a) ? a : -1) === (Number.isFinite(b) ? b : -1)
        if (!rangeMatches(left.rangeStart, right.rangeStart) || !rangeMatches(left.rangeEnd, right.rangeEnd)) return false
        if (Number.isFinite(left.duration) && Number.isFinite(right.duration)) {
            return Math.abs(left.duration - right.duration) <= 0.1
        }
        return !Number.isFinite(left.duration) && !Number.isFinite(right.duration)
    }

    function attachVideoSegmentAlternateSizes(primarySegments, alternateVariantInfos) {
        const alternatesByKey = new Map()
        for (const variantInfo of alternateVariantInfos) {
            for (const segment of variantInfo.segments) {
                const key = videoSegmentPathKey(segment)
                if (!alternatesByKey.has(key)) alternatesByKey.set(key, [])
                alternatesByKey.get(key).push(segment)
            }
        }
        for (const segment of primarySegments) {
            const key = videoSegmentPathKey(segment)
            segment.alternateUrls = Array.from(new Set((alternatesByKey.get(key) || [])
                .filter(candidate => matchingVideoSegmentPath(segment, candidate))
                .map(candidate => candidate.url)))
                .filter(url => url !== segment.url)
        }
    }

    async function loadVideoVariantInfo(fileInfo, variant) {
        const playlistText = await fetchVideoList(variant.url)
        const segments = parseM3u8Segments(playlistText, variant.url)
        if (!segments.length) throw new Error(variant.display + ' 播放列表没有找到视频分片')
        const segmentSignature = videoSegmentSignature(segments)
        const stableKey = fileInfo.stableKey || fileInfo.masterUrl || fileInfo.url
        return {
            filename: fileInfo.filename,
            display: variant.display,
            codecInfo: variant.codecInfo || classifyM3u8Codecs(''),
            url: variant.url,
            masterUrl: fileInfo.masterUrl,
            stableKey: stableKey,
            playlistCandidates: fileInfo.playlistCandidates || [],
            segments: segments,
            container: /#EXT-X-MAP:/i.test(playlistText) ? 'mp4' : 'ts',
            segmentSignature: segmentSignature,
            hasDiscontinuity: segments.some(segment => segment.discontinuityBefore),
            jobId: videoJobId(stableKey, fileInfo.filename, segmentSignature)
        }
    }

    async function probeVideoVariantPlaylists(fileInfo, variants) {
        const probed = []
        for (const variant of variants) {
            try {
                const info = await loadVideoVariantInfo(fileInfo, variant)
                info.variant = variant
                probed.push(info)
            } catch (error) {
                if (isVideoAccessDenied(error)) throw error
                console.warn('[MissAV 下载] 清晰度 ' + variant.display + ' 分片路径探测失败：', error)
            }
        }
        return probed
    }

    async function loadBestVideoInfo(candidates, filename, stableKey) {
        const list = (Array.isArray(candidates) ? candidates : [candidates])
            .map(url => String(url || ''))
            .filter(url => /^https?:\/\//i.test(url))
        if (!list.length) throw new Error('未能从页面中提取到播放列表地址')
        const errors = []
        for (let i = 0; i < list.length; i++) {
            const masterUrl = list[i]
            try {
                const masterText = await fetchVideoList(masterUrl)
                const variants = parseM3u8Variants(masterText, masterUrl)
                const orderedVariants = orderM3u8Variants(variants)
                const fileInfoBase = {
                    filename: filename,
                    masterUrl: masterUrl,
                    stableKey: stableKey || masterUrl,
                    playlistCandidates: list
                }
                const probedVariants = orderedVariants.length
                    ? await probeVideoVariantPlaylists(fileInfoBase, orderedVariants)
                    : []
                if (orderedVariants.length && !probedVariants.length) {
                    throw new Error('找到清晰度列表，但所有分片播放列表都无法读取')
                }
                const bestInfo = probedVariants[0] || null
                const playlistUrl = bestInfo ? bestInfo.url : masterUrl
                const playlistText = bestInfo ? null : masterText
                const segments = bestInfo ? bestInfo.segments : parseM3u8Segments(playlistText, playlistUrl)
                if (!segments.length) throw new Error('播放列表没有找到视频分片')
                const alternateVariants = bestInfo ? probedVariants.slice(1) : []
                if (bestInfo) attachVideoSegmentAlternateSizes(segments, alternateVariants)
                const segmentSignature = videoSegmentSignature(segments)
                console.log('[MissAV 下载] 使用播放列表：' + masterUrl +
                    '（候选 ' + (i + 1) + '/' + list.length + '）')
                return {
                    filename: filename,
                    display: bestInfo ? bestInfo.display : '最高分辨率',
                    codecInfo: bestInfo ? bestInfo.codecInfo : classifyM3u8Codecs(''),
                    url: playlistUrl,
                    masterUrl: masterUrl,
                    stableKey: stableKey || masterUrl,
                    playlistCandidates: list,
                    probedVariantCount: probedVariants.length,
                    probedVariantInfos: probedVariants,
                    variantFallbacks: probedVariants.slice(1).map(item => item.variant),
                    segments: segments,
                    container: bestInfo ? bestInfo.container : /#EXT-X-MAP:/i.test(playlistText) ? 'mp4' : 'ts',
                    segmentSignature: segmentSignature,
                    hasDiscontinuity: segments.some(segment => segment.discontinuityBefore),
                    // 缓存键用不随 CDN 域名漂移的 stableKey，避免换域名后旧分片失联。
                    jobId: videoJobId(stableKey || masterUrl, filename, segmentSignature)
                }
            } catch (error) {
                errors.push(masterUrl.replace(/\?.*$/, '') + ' → ' + ((error && error.message) || error))
                console.warn('[MissAV 下载] 播放列表候选 ' + (i + 1) + '/' + list.length + ' 失败：', error)
            }
        }
        throw new Error('所有播放列表地址均失败：' + errors.join('；'))
    }

    // 从页面 URL 的 slug 提取番号，用于磁力搜索
    function extractCode() {
        const seg = (location.pathname.split('/').filter(Boolean).pop() || '')
        let m = seg.match(/fc2-?(ppv-?)?\d{5,}/i)
        if (m) return m[0].toUpperCase().replace(/_/g, '-')
        m = seg.match(/\d*[a-z]+\d*-\d+/i)
        if (m) return m[0].toUpperCase()
        return seg.toUpperCase()
    }
    // 生成「按番号去各磁力站搜现成磁力」的旧入口，保留作兼容参考。
    function legacyCreateMagnetSearchElement(code) {
        const sites = [
            { name: 'Sukebei', url: 'https://sukebei.nyaa.si/?f=0&c=0_0&q=' + encodeURIComponent(code) },
            { name: 'TorrentKitty', url: 'https://www.torrentkitty.tv/search/' + encodeURIComponent(code) },
            { name: 'JavBus', url: 'https://www.javbus.com/search/' + encodeURIComponent(code) },
            { name: 'BTDIG', url: 'https://btdig.com/search?q=' + encodeURIComponent(code) }
        ]
        const wrap = document.createElement('div')
        wrap.style.cssText = 'width:100%; padding:8px 5px; margin-bottom:6px; border:1px solid deepskyblue; border-radius:6px;'
        const label = document.createElement('div')
        label.style.cssText = 'color:white; font-size:13px; margin-bottom:6px;'
        label.textContent = '番号 ' + code + ' — 去这些站搜现成磁力，复制丢 115 离线（115 缓存命中常常秒存）：'
        wrap.appendChild(label)
        const row = document.createElement('div')
        row.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center;'
        sites.forEach(s => {
            const a = document.createElement('a')
            a.href = s.url
            a.target = '_blank'
            a.rel = 'noopener'
            a.textContent = '🔍 ' + s.name
            a.style.cssText = 'background-color:deepskyblue; color:black; font-weight:bold; padding:4px 10px; border-radius:4px; text-decoration:none;'
            row.appendChild(a)
        })
        const copy = document.createElement('button')
        copy.textContent = '复制番号'
        copy.style.cssText = 'background-color:lightgray; color:black; padding:4px 10px; border-radius:4px;'
        copy.addEventListener('click', () => {
            navigator.clipboard.writeText(code).then(() => alert('已复制番号：' + code))
        })
        row.appendChild(copy)
        wrap.appendChild(row)
        return wrap
    }
    function requestMagnetPage(url, timeoutMs) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('脚本缺少 GM_xmlhttpRequest 权限'))
                return
            }
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                timeout: timeoutMs || 12000,
                headers: { Accept: 'text/html,application/xhtml+xml' },
                onload: response => {
                    if (response.status >= 200 && response.status < 400) {
                        resolve(response.responseText || '')
                    } else {
                        reject(new Error('HTTP ' + response.status))
                    }
                },
                ontimeout: () => reject(new Error('请求超时')),
                onerror: () => reject(new Error('请求失败'))
            })
        })
    }

    function decodeHtmlText(value) {
        const textarea = document.createElement('textarea')
        textarea.innerHTML = String(value || '')
        return textarea.value
    }

    function stripHtmlText(value) {
        return decodeHtmlText(String(value || '')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim()
    }

    function parseMagnetSize(text) {
        const match = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*(TB|TIB|GB|GIB|MB|MIB|KB|KIB|B)\b/i)
        if (!match) return 0
        const unit = match[2].toUpperCase()
        const value = Number(match[1].replace(',', '.'))
        const factor = {
            B: 1,
            KB: 1000,
            KIB: 1024,
            MB: 1000 * 1000,
            MIB: 1024 * 1024,
            GB: 1000 * 1000 * 1000,
            GIB: 1024 * 1024 * 1024,
            TB: 1000 * 1000 * 1000 * 1000,
            TIB: 1024 * 1024 * 1024 * 1024
        }
        return value * (factor[unit] || 0)
    }

    function magnetContext(html, index) {
        const rowStart = html.lastIndexOf('<tr', index)
        const rowEnd = html.indexOf('</tr>', index)
        if (rowStart >= 0 && rowEnd > rowStart) {
            return html.slice(rowStart, rowEnd + 5)
        }
        const listStart = html.lastIndexOf('<li', index)
        const listEnd = html.indexOf('</li>', index)
        if (listStart >= 0 && listEnd > listStart) {
            return html.slice(listStart, listEnd + 5)
        }
        return html.slice(Math.max(0, index - 1800), Math.min(html.length, index + 1200))
    }

    function parseMagnetResults(html, sourceName) {
        const results = []
        const magnetRe = /<a\b[^>]*href\s*=\s*["'](magnet:\?[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
        let match
        while ((match = magnetRe.exec(html))) {
            const magnet = decodeHtmlText(match[1]).replace(/\s+/g, '')
            if (!magnet || results.some(item => item.magnet === magnet)) continue
            const context = magnetContext(html, match.index)
            const links = []
            const linkRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
            let linkMatch
            while ((linkMatch = linkRe.exec(context))) {
                const href = decodeHtmlText(linkMatch[1])
                const label = stripHtmlText(linkMatch[2])
                if (!/^magnet:/i.test(href) && label && !/^magnet$/i.test(label) && !/^复制$/i.test(label)) {
                    links.push({ href: href, label: label })
                }
            }
            const text = stripHtmlText(context)
            const titleLink = links.find(item => /\/(?:view|torrent|detail)\//i.test(item.href)) ||
                links.find(item => item.label.length > 20) ||
                links[0]
            const title = (titleLink && titleLink.label) || text || sourceName + ' 磁力'
            results.push({
                source: sourceName,
                name: title.substring(0, 180),
                magnet: magnet,
                sizeBytes: parseMagnetSize(text),
                sizeLabel: (text.match(/(\d+(?:[.,]\d+)?)\s*(TB|TIB|GB|GIB|MB|MIB|KB|KIB)\b/i) || [])[0] || '容量未知',
                quality: qualityFromText(title),
                detailUrl: titleLink ? titleLink.href : ''
            })
        }
        return results
    }

    function extractMagnetDetailLinks(html, baseUrl) {
        const links = []
        const linkRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
        let match
        while ((match = linkRe.exec(html))) {
            const href = decodeHtmlText(match[1])
            const label = stripHtmlText(match[2])
            if (!label || /^magnet:/i.test(href)) continue
            if (!/(\/view\/|\/torrent\/|\/detail\/|\/download\/)/i.test(href)) continue
            try {
                const absolute = new URL(href, baseUrl).href
                if (!links.some(item => item.url === absolute)) {
                    links.push({ url: absolute, label: label })
                }
            } catch (error) {}
        }
        return links.slice(0, 4)
    }

    async function searchMagnetSource(source, options) {
        const settings = options || {}
        const html = await requestMagnetPage(source.url, settings.timeoutMs)
        let results = parseMagnetResults(html, source.name)
        if (settings.expandDetails !== false && results.length < 3) {
            const detailLinks = extractMagnetDetailLinks(html, source.url)
            const detailResults = await Promise.all(detailLinks.map(async link => {
                try {
                    const detailHtml = await requestMagnetPage(link.url, settings.timeoutMs)
                    return parseMagnetResults(detailHtml, source.name).map(item => {
                        item.name = link.label || item.name
                        item.detailUrl = link.url
                        return item
                    })
                } catch (error) {
                    return []
                }
            }))
            results = results.concat(detailResults.flat())
        }
        return results
    }

    function rankMagnetResults(groups) {
        const all = []
        groups.forEach(group => {
            group.forEach(item => {
                if (!all.some(existing => existing.magnet === item.magnet)) all.push(item)
            })
        })
        return all.sort((a, b) => {
            const aPreferred = /(破解|reducing[\s._-]*mosaic)/i.test(a.name) ? 1 : 0
            const bPreferred = /(破解|reducing[\s._-]*mosaic)/i.test(b.name) ? 1 : 0
            return (bPreferred - aPreferred) ||
                ((b.sizeBytes || 0) - (a.sizeBytes || 0)) ||
                ((b.quality || 0) - (a.quality || 0))
        })
    }

    function chooseMagnetResults(groups, limit) {
        return rankMagnetResults(groups).slice(0, limit || 3)
    }

    function ensureMagnetStyles() {
        if (document.getElementById('missav-magnet-styles')) return
        const style = document.createElement('style')
        style.id = 'missav-magnet-styles'
        style.textContent = [
            '.missav-magnet-panel{width:100%;box-sizing:border-box;padding:12px;margin-bottom:10px;border:1px solid #22d3ee;border-radius:10px;background:linear-gradient(135deg,#111827,#172033);color:#e5eef7;font-family:Arial,sans-serif;}',
            '.missav-magnet-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;}',
            '.missav-magnet-title{font-size:14px;font-weight:700;color:#f4fbff;}',
            '.missav-magnet-status{font-size:12px;color:#a9e8f1;min-height:18px;}',
            '.missav-magnet-manual{display:flex;flex-wrap:wrap;gap:6px;padding:9px 0;border-top:1px solid rgba(148,163,184,.22);border-bottom:1px solid rgba(148,163,184,.22);}',
            '.missav-magnet-link,.missav-magnet-copycode{display:inline-flex;align-items:center;justify-content:center;min-height:30px;padding:0 10px;border:0;border-radius:6px;background:#26364d;color:#e8f7ff;font-size:12px;font-weight:600;text-decoration:none;cursor:pointer;}',
            '.missav-magnet-link:hover,.missav-magnet-copycode:hover{background:#0ea5e9;color:#07111f;}',
            '.missav-magnet-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:9px;margin-top:10px;}',
            '.missav-magnet-card{min-width:0;display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid #35516b;border-radius:8px;background:#1c2738;box-shadow:0 3px 10px rgba(0,0,0,.18);}',
            '.missav-magnet-card-top{display:flex;align-items:flex-start;gap:7px;min-width:0;}',
            '.missav-magnet-rank{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:#0ea5e9;color:#07111f;font-weight:800;font-size:12px;}',
            '.missav-magnet-card-title{min-width:0;color:#f8fbff;font-size:12px;line-height:1.45;word-break:break-word;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}',
            '.missav-magnet-meta{display:flex;flex-wrap:wrap;gap:6px;color:#9fd7df;font-size:11px;}',
            '.missav-magnet-tag{padding:2px 5px;border-radius:4px;background:#29445a;color:#c9f5ff;}',
            '.missav-magnet-tag.preferred{background:#71451b;color:#ffe4ad;}',
            '.missav-magnet-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;}',
            '.missav-magnet-action{display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 9px;border:0;border-radius:5px;background:#dbeafe;color:#0b2239;font-size:12px;font-weight:700;text-decoration:none;cursor:pointer;}',
            '.missav-magnet-action:hover{filter:brightness(1.08);}',
            '.missav-magnet-more{display:none;margin:10px auto 0;min-height:30px;padding:0 16px;border:1px solid #38bdf8;border-radius:6px;background:transparent;color:#bdefff;font-size:12px;cursor:pointer;}',
            '@media (max-width:560px){.missav-magnet-head{align-items:flex-start;flex-direction:column;}.missav-magnet-results{grid-template-columns:1fr;}.missav-magnet-link,.missav-magnet-copycode{flex:1 1 auto;}}'
        ].join('\n')
        document.head.appendChild(style)
    }

    function createMagnetCard(item, rank) {
        const card = document.createElement('div')
        card.className = 'missav-magnet-card'

        const top = document.createElement('div')
        top.className = 'missav-magnet-card-top'
        const rankBadge = document.createElement('span')
        rankBadge.className = 'missav-magnet-rank'
        rankBadge.textContent = String(rank)
        top.appendChild(rankBadge)
        const name = document.createElement('div')
        name.className = 'missav-magnet-card-title'
        name.textContent = item.name
        name.title = item.magnet
        top.appendChild(name)
        card.appendChild(top)

        const meta = document.createElement('div')
        meta.className = 'missav-magnet-meta'
        const sourceTag = document.createElement('span')
        sourceTag.className = 'missav-magnet-tag'
        sourceTag.textContent = item.source
        meta.appendChild(sourceTag)
        const sizeTag = document.createElement('span')
        sizeTag.className = 'missav-magnet-tag'
        sizeTag.textContent = item.sizeLabel
        meta.appendChild(sizeTag)
        if (/(破解|reducing[\s._-]*mosaic)/i.test(item.name)) {
            const preferredTag = document.createElement('span')
            preferredTag.className = 'missav-magnet-tag preferred'
            preferredTag.textContent = '优先词'
            meta.appendChild(preferredTag)
        }
        card.appendChild(meta)

        const actions = document.createElement('div')
        actions.className = 'missav-magnet-actions'
        const copy = document.createElement('button')
        copy.className = 'missav-magnet-action'
        copy.textContent = '复制磁力'
        copy.addEventListener('click', () => {
            navigator.clipboard.writeText(item.magnet).then(() => {
                copy.textContent = '已复制'
                setTimeout(() => { copy.textContent = '复制磁力' }, 1500)
            }).catch(error => {
                console.error('[磁力搜索] 复制失败', error)
                alert('复制失败，请检查浏览器剪贴板权限')
            })
        })
        actions.appendChild(copy)

        const to115 = document.createElement('button')
        to115.className = 'missav-magnet-action'
        to115.textContent = '转存115'
        to115.addEventListener('click', () => submitTo115(item.magnet, to115))
        actions.appendChild(to115)
        card.appendChild(actions)
        return card
    }

    // 先搜索 Sukebei、BTDIG；两站都没有结果时，再自动扩展到其余站点。
    function createMagnetSearchElement(code) {
        ensureMagnetStyles()
        const sites = [
            { name: 'Sukebei', url: 'https://sukebei.nyaa.si/?f=0&c=0_0&q=' + encodeURIComponent(code) },
            { name: 'TorrentKitty', url: 'https://www.torrentkitty.tv/search/' + encodeURIComponent(code) },
            { name: 'JavBus', url: 'https://www.javbus.com/search/' + encodeURIComponent(code) },
            { name: 'BTDIG', url: 'https://btdig.com/search?q=' + encodeURIComponent(code) },
            { name: 'Nyaa', url: 'https://nyaa.si/?f=0&c=0_0&q=' + encodeURIComponent(code) },
            { name: 'Tokyo Toshokan', url: 'https://www.tokyotosho.info/search.php?terms=' + encodeURIComponent(code) + '&type=0' }
        ]
        const autoSites = [sites[0], sites[3]]
        const fallbackSites = sites.filter(site => !autoSites.includes(site))
        const wrap = document.createElement('div')
        wrap.id = 'missav-magnet-panel'
        wrap.className = 'missav-magnet-panel'

        const head = document.createElement('div')
        head.className = 'missav-magnet-head'
        const title = document.createElement('div')
        title.className = 'missav-magnet-title'
        title.textContent = '番号 ' + code + ' · 现成磁力'
        head.appendChild(title)
        const rule = document.createElement('div')
        rule.className = 'missav-magnet-status'
        rule.textContent = '优先“破解 / Reducing Mosaic”，其次按单个文件容量排序'
        head.appendChild(rule)
        wrap.appendChild(head)

        const status = document.createElement('div')
        status.className = 'missav-magnet-status'
        status.textContent = '首轮搜索中：Sukebei、BTDIG；若无结果将自动搜索其他站点'
        wrap.appendChild(status)

        const manualLabel = document.createElement('div')
        manualLabel.textContent = '手动搜索入口'
        manualLabel.style.cssText = 'margin-top:8px;color:#8fb8c5;font-size:11px;'
        wrap.appendChild(manualLabel)
        const manualRow = document.createElement('div')
        manualRow.className = 'missav-magnet-manual'
        sites.forEach(site => {
            const link = document.createElement('a')
            link.className = 'missav-magnet-link'
            link.href = site.url
            link.target = '_blank'
            link.rel = 'noopener'
            link.textContent = '🔍 ' + site.name
            manualRow.appendChild(link)
        })
        const copyCode = document.createElement('button')
        copyCode.className = 'missav-magnet-copycode'
        copyCode.textContent = '复制番号'
        copyCode.addEventListener('click', () => {
            navigator.clipboard.writeText(code).then(() => {
                copyCode.textContent = '已复制番号'
                setTimeout(() => { copyCode.textContent = '复制番号' }, 1500)
            })
        })
        manualRow.appendChild(copyCode)
        wrap.appendChild(manualRow)

        const cards = document.createElement('div')
        cards.className = 'missav-magnet-results'
        wrap.appendChild(cards)
        const more = document.createElement('button')
        more.className = 'missav-magnet-more'
        more.textContent = '加载更多'
        wrap.appendChild(more)

        const allResults = []
        const sourceState = {}
        let visibleLimit = 3
        let finishedSources = 0
        let fallbackStarted = false

        const renderResults = () => {
            const ranked = rankMagnetResults([allResults])
            cards.replaceChildren()
            ranked.slice(0, visibleLimit).forEach((item, index) => {
                cards.appendChild(createMagnetCard(item, index + 1))
            })
            if (ranked.length > visibleLimit) {
                more.style.display = 'inline-flex'
                more.textContent = '加载更多（还剩 ' + (ranked.length - visibleLimit) + ' 条）'
            } else {
                more.style.display = 'none'
            }
            const sourceText = sites.map(site => site.name + '：' + (sourceState[site.name] || '待启动')).join(' · ')
            status.textContent = (fallbackStarted ? '扩展自动搜索' : '首轮自动搜索') + ' · ' + sourceText +
                (ranked.length ? ' · 当前 ' + ranked.length + ' 条候选' : '')
            if (fallbackStarted && finishedSources === fallbackSites.length && !ranked.length) {
                status.textContent = '自动扩展搜索也未解析到磁力，请使用下方手动入口；站点反爬或超时不影响手动搜索。'
            }
        }

        more.addEventListener('click', () => {
            visibleLimit += 3
            renderResults()
        })

        const startSearch = (sourceList) => {
            if (sourceList === fallbackSites) fallbackStarted = true
            finishedSources = 0
            sourceList.forEach(site => {
                sourceState[site.name] = '搜索中'
                searchMagnetSource(site, { expandDetails: sourceList === fallbackSites, timeoutMs: 8000 }).then(items => {
                    items.forEach(item => {
                        if (!allResults.some(existing => existing.magnet === item.magnet)) {
                            allResults.push(item)
                        }
                    })
                    sourceState[site.name] = '已返回 ' + items.length + ' 条'
                    finishedSources += 1
                    if (sourceList === autoSites && finishedSources === autoSites.length && !allResults.length && !fallbackStarted) {
                        startSearch(fallbackSites)
                    } else {
                        renderResults()
                    }
                }).catch(error => {
                    sourceState[site.name] = '失败'
                    finishedSources += 1
                    console.warn('[磁力搜索] ' + site.name + '：', error)
                    if (sourceList === autoSites && finishedSources === autoSites.length && !allResults.length && !fallbackStarted) {
                        startSearch(fallbackSites)
                    } else {
                        renderResults()
                    }
                })
            })
            renderResults()
        }

        startSearch(autoSites)
        return wrap
    }

    window.addEventListener('load', () => {
        const tools = document.querySelector('.order-first .mt-4') || document.querySelector('.order-first')
        if (!tools) {
            console.warn('[MissAV 下载] 未找到工具栏容器 (.order-first .mt-4)，页面结构可能已变化。')
            return
        }
        const h1 = document.querySelector('.order-first .mt-4 h1') || document.querySelector('h1')
        const filename = (h1 && h1.textContent.trim()) || 'missav_video'
        const flexDiv = document.createElement('div')
        flexDiv.className = 'flex justify-center space-x-4 md:space-x-6 py-8 rounded-md shadow-sm'
        flexDiv.style.flexDirection = 'column'
        flexDiv.style.alignItems = 'baseline'
        // 原脚本会移除工具栏内自带的占位块；做存在性保护，结构变化时不抛错中断
        if (tools.children.length > 1) {
            tools.removeChild(tools.children[1])
        }
        tools.appendChild(flexDiv)

        // 番号磁力搜索入口（不依赖视频地址，m3u8 抓取失败也能用）
        const code = extractCode()
        // 进入页面后自动查询当前浏览器登录的 115 网盘；结果卡片固定显示在左上角。
        const cloudCard = create115CloudSearchElement(code)
        flexDiv.appendChild(createMagnetSearchElement(code))

        const uuid = extractVideoUuid()
        if (!uuid) {
            console.warn('[MissAV 下载] 未能从页面中提取视频 UUID，无法生成下载链接。')
            return
        }
        // 不再写死 CDN 域名：优先用播放器实际加载的 m3u8，旧地址只作兜底候选。
        const stableKey = 'https://surrit.com/' + uuid + '/playlist.m3u8'
        resolveVideoPlaylistCandidates(uuid).then(candidates => {
            console.log('[MissAV 下载] m3u8 候选地址:', candidates)
            return loadBestVideoInfo(candidates, filename, stableKey)
        }).then(async fileInfo => {
            await reconcileVideoJobId(fileInfo)
            attachVideoDownloadTo115Card(cloudCard, fileInfo)
        }).catch(err => {
            console.error('[MissAV 下载] 获取 m3u8 失败:', err)
            showVideoDownloadErrorOn115Card(cloudCard, err)
        })
    })
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installNativeMissav115TransferObserver, { once: true })
    } else {
        installNativeMissav115TransferObserver()
    }
    if (is115UserPage()) {
        install115ParentRenameSync()
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', install115LocalSyncLifecycle, { once: true })
        } else {
            setTimeout(install115LocalSyncLifecycle, 0)
        }
    }
    setTimeout(handle115OfflineHandoff, 0)
})();

// ===== 字幕搜索助手 =====
(function() {
    'use strict';
    if (/(^|\.)115\.com$/i.test(location.hostname)) return;

    // ==================== 全局配置常量 ====================
    const CONFIG = {
        CACHE_KEY: 'av_subtitle_cache',
        CACHE_VERSION: 3,
        CACHE_EXPIRATION_DAYS: 30,
        SEARCH_CACHE_KEY: 'av_subtitle_search_cache_v1',
        SEARCH_CACHE_TTL: 7 * 24 * 60 * 60 * 1000,
        SEARCH_CACHE_MAX_ENTRIES: 20,
        CHINESE_ONLY_KEY: 'av_subtitle_chinese_only_v1',
        SUBTITLE_PREFERENCE_KEY: 'av_subtitle_last_selection_v1',
        API_REQUEST_DELAY: 1200,
        VIDEO_CARD_SELECTOR: '.card, .aspect-w-16, .video-item, [class*="video"], .movie-item, .video-card, .item, .video-card, [data-href*="/video/"]',
        DEFAULT_SPEED: 1.25
    };

    // ==================== 全局状态 ====================
    const state = {
        currentVideo: null,
        subtitleData: [],
        lastSubtitleIndex: -1,
        subtitleOffset: 0,
        subtitleEnabled: true,
        subtitleStyle: 'none',
        subtitleFontSize: 24,
        subtitleBgOpacity: 0.7,
        currentVolume: 1,
        currentSpeed: CONFIG.DEFAULT_SPEED,
        isAccelerating: false,
        eventListeners: new Map()
    };

    // ==================== 工具函数 ====================
    function debounce(fn, wait) {
        let timeout;
        return function(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => fn.apply(this, args), wait);
        };
    }

    function showToast(msg, duration = 2000) {
        let toast = document.getElementById('av-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'av-toast';
            toast.style.cssText = `
                position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
                background: rgba(0,0,0,0.85); color: white;
                padding: 10px 16px; border-radius: 8px;
                z-index: 9999999; font-size: 13px;
                max-width: 85vw; word-break: break-word;
                pointer-events: none; transition: opacity 0.3s;
                white-space: nowrap;
            `;
            document.body.appendChild(toast);
        }
        toast.textContent = msg;
        toast.style.opacity = '1';
        if (toast.timeoutId) clearTimeout(toast.timeoutId);
        toast.timeoutId = setTimeout(() => { toast.style.opacity = '0'; }, duration);
    }

    // ==================== 番号解析模块 ====================
    function parseVideoIDFromURL(url) {
        try {
            let path = url;
            try {
                const urlObj = new URL(url, location.origin);
                path = urlObj.pathname;
            } catch(e) {}

            const pathSegments = path.split('/').filter(s => s.length > 0);
            if (pathSegments.length === 0) return '';

            let lastSegment = pathSegments[pathSegments.length - 1];
            lastSegment = lastSegment.replace(/\.(html|htm|php|asp|jsp)$/i, '');

            let match = lastSegment.match(/([A-Za-z]{2,6})-(\d{3,6})/i);
            if (match) return `${match[1].toUpperCase()}-${match[2]}`;
            match = lastSegment.match(/([A-Za-z]{2,6})(\d{3,6})/i);
            if (match) return `${match[1].toUpperCase()}-${match[2]}`;
            match = lastSegment.match(/([A-Za-z]{2,6})-(\d{3,6})-([A-Za-z0-9]+)/i);
            if (match) return `${match[1].toUpperCase()}-${match[2]}`;
            match = lastSegment.match(/([A-Za-z]{2,6})_(\d{3,6})/i);
            if (match) return `${match[1].toUpperCase()}-${match[2]}`;
            return '';
        } catch (e) { return ''; }
    }

    function parseVideoIDFromTitle(title) {
        if (!title) return '';
        let match = title.match(/([A-Z]{2,6})-(\d{3,6})/);
        if (match) return `${match[1]}-${match[2]}`;
        match = title.match(/([A-Z]{2,6})(\d{3,6})/);
        if (match) return `${match[1]}-${match[2]}`;
        match = title.match(/FC2-?(\d{6,8})/i);
        if (match) return `FC2-${match[1]}`;
        return '';
    }

    function getCurrentVideoID() {
        let id = parseVideoIDFromURL(location.href);
        if (id && /^[A-Z]{2,6}-\d{3,6}$/.test(id)) return id;
        id = parseVideoIDFromTitle(document.title);
        if (id) return id;
        if (window.top !== window.self) {
            try {
                id = parseVideoIDFromTitle(window.top.document.title);
                if (id) return id;
            } catch(e) {}
        }
        return '';
    }

    function isValidVideoID(vid) {
        if (!vid) return false;
        if (/^[A-Z]{2,6}-\d{3,6}$/.test(vid)) return true;
        if (/^FC2-\d{6,8}$/i.test(vid)) return true;
        return false;
    }

    // ==================== 字幕API模块 ====================
    const requestAPI = typeof GM_xmlhttpRequest !== 'undefined' ? GM_xmlhttpRequest : null;

    function gmGetText(url, options = {}) {
        return new Promise((resolve, reject) => {
            if (!requestAPI) return reject(new Error('GM_xmlhttpRequest is missing'))
            requestAPI({
                method: 'GET', url: url, headers: options.headers || {}, timeout: options.timeout || 20000,
                onload: response => {
                    if (Number(response.status) >= 200 && Number(response.status) < 300) resolve(response.responseText || '')
                    else reject(new Error('请求失败：HTTP ' + response.status))
                },
                ontimeout: () => reject(new Error('请求超时')),
                onerror: () => reject(new Error('请求失败（网络或跨域被拦截）'))
            })
        })
    }

    function fetchSubtitleAPI(url) {
        return new Promise((resolve, reject) => {
            if (!requestAPI) return reject(new Error('GM_xmlhttpRequest is missing'));
            requestAPI({
                method: "GET",
                url: url,
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest",
                    "Cache-Control": "no-cache",
                    "Referer": location.href,
                    "Origin": location.origin
                },
                timeout: 15000,
                onload: (res) => {
                    if (res.status >= 200 && res.status < 300) {
                        try { resolve(JSON.parse(res.responseText)); }
                        catch (e) { reject(new Error('JSON解析失败')); }
                    } else { reject(new Error(`HTTP错误 ${res.status}`)); }
                },
                onerror: () => reject(new Error('网络错误')),
                ontimeout: () => reject(new Error('请求超时'))
            });
        });
    }

    function searchXunlei(keyword) {
        return new Promise((resolve) => {
            requestAPI({
                method: 'GET',
                url: `https://api-shoulei-ssl.xunlei.com/oracle/subtitle?name=${encodeURIComponent(keyword)}`,
                timeout: 10000,
                onload: (res) => {
                    try {
                        const data = JSON.parse(res.responseText);
                        if (data.code === 0 && data.data) {
                            const supportedExts = ['.srt', '.vtt', '.ass'];
                            resolve(data.data.filter(i => i.url && supportedExts.some(ext => i.url.toLowerCase().includes(ext))).map(i => ({
                                name: i.name,
                                url: i.url,
                                source: '迅雷'
                            })));
                        } else resolve([]);
                    } catch (e) { resolve([]); }
                },
                onerror: () => resolve([])
            });
        });
    }

    function get115VideoID() {
        const text = [document.title, document.body?.innerText || ''].join(' ');
        const m = text.match(/\b([A-Za-z]{2,6}[-_ ]?\d{3,8})\b/);
        return m ? m[1].replace(' ','-').replace('_','-').toUpperCase() : '';
    }
    function fetchSubDogJSON(url) {
        return new Promise((resolve, reject) => {
            const token = localStorage.getItem('backend_auth_token') || '';
            requestAPI({ method:'GET', url, headers:{Accept:'application/json', ...(token ? {Authorization:'Bearer '+token} : {})}, timeout:20000,
                onload:r => { try { const data=JSON.parse(r.responseText||'{}'); resolve(data); } catch(e) { reject(e); } }, onerror:reject, ontimeout:reject });
        });
    }
    async function searchSubDog(keyword) {
        if (!/115\.com$/i.test(location.hostname) && !location.hostname.endsWith('.115.com')) return [];
        try {
            const data = await fetchSubDogJSON('https://api.sub-dog.top/api/subtitles/variants/'+encodeURIComponent(keyword));
            const variants = Array.isArray(data?.variants) ? data.variants : [];
            return (await Promise.all(variants.slice(0,12).map(async v => {
                const id=v.video_id||v.vid||v.id; if(!id) return null;
                try { const token=localStorage.getItem('backend_auth_token')||''; const text=await gmGetText('https://api.sub-dog.top/api/subtitle/'+encodeURIComponent(id), token?{Authorization:'Bearer '+token,Accept:'text/plain'}:{}); if(!text) return null; return {source:'字幕狗（115在线）',name:v.name||('字幕 '+id),url:'data:text/plain;charset=utf-8,'+encodeURIComponent(text),text,online:true}; } catch(e){ return null; }
            }))).filter(Boolean);
        } catch(e) { return []; }
    }

    async function searchSubtitleCat(keyword) {
        try {
            const html = await gmGetText('https://www.subtitlecat.com/index.php?search='+encodeURIComponent(keyword));
            const pages = [...html.matchAll(/href=["']([^"']*subs\/[^"']+\.html)["']/gi)].map(m => 'https://www.subtitlecat.com/'+m[1].replace(/^\.\//,''));
            const unique = [...new Set(pages)].slice(0, 5), out=[];
            for (const page of unique) { const h=await gmGetText(page); for (const m of h.matchAll(/href=["']([^"']+\.(?:srt|vtt|ass))["']/gi)) { const u=new URL(m[1].replace(/&amp;/g,'&'),page).href; out.push({source:'SubtitleCat',name:decodeURIComponent(u.split('/').pop()),url:u,online:true}); } }
            return out;
        } catch(e) { return []; }
    }

    function normalizeSubtitleKeyword(keyword) {
        return String(keyword || '').trim().replace(/\s+/g, ' ').toUpperCase()
    }

    function parseSubtitleCode(value) {
        const match = normalizeSubtitleKeyword(value).match(/^([A-Z]{2,10})[-_ ]?(\d{1,8})$/)
        if (!match) return null
        return { prefix: match[1], number: String(Number(match[2])) }
    }

    function subtitleResultMatchesKeyword(item, keyword) {
        const target = parseSubtitleCode(keyword)
        if (!target) return true
        const itemUrl = String(item && item.url || '')
        const source = [item && item.name, item && item.title, /^data:/i.test(itemUrl) ? '' : itemUrl, item && item.pageUrl]
            .filter(Boolean)
            .join(' ')
        const pattern = /(?:^|[^A-Z0-9])([A-Z]{2,10})[-_ ]?(\d{1,8})(?!\d)/gi
        for (const match of source.matchAll(pattern)) {
            if (match[1].toUpperCase() === target.prefix && String(Number(match[2])) === target.number) return true
        }
        return false
    }

    function subtitleResultMatchScore(item, keyword) {
        if (!subtitleResultMatchesKeyword(item, keyword)) return -1
        const compactKeyword = normalizeSubtitleKeyword(keyword).replace(/[\s_-]+/g, '')
        const name = normalizeSubtitleKeyword(item && item.name).replace(/[\s_-]+/g, '')
        const url = normalizeSubtitleKeyword(item && item.url).replace(/[\s_-]+/g, '')
        if (name.includes(compactKeyword)) return 3
        if (url.includes(compactKeyword)) return 2
        return 1
    }

    function readSubtitleSearchCache(keyword) {
        const key = normalizeSubtitleKeyword(keyword)
        if (!key) return []
        try {
            const cache = JSON.parse(localStorage.getItem(CONFIG.SEARCH_CACHE_KEY) || '{}')
            const entry = cache[key]
            if (!entry || !Array.isArray(entry.items)) return []
            if (Date.now() - Number(entry.timestamp || 0) > CONFIG.SEARCH_CACHE_TTL) {
                delete cache[key]
                localStorage.setItem(CONFIG.SEARCH_CACHE_KEY, JSON.stringify(cache))
                return []
            }
            return entry.items
        } catch (error) {
            return []
        }
    }

    function saveSubtitleSearchCache(keyword, items) {
        const key = normalizeSubtitleKeyword(keyword)
        if (!key || !Array.isArray(items)) return
        try {
            const cache = JSON.parse(localStorage.getItem(CONFIG.SEARCH_CACHE_KEY) || '{}')
            const cachedItems = items.slice(0, 20).map(item => {
                const result = {
                    source: item.source || '未知来源',
                    name: item.name || '字幕',
                    url: item.url || ''
                }
                if (item.webProvider) result.webProvider = item.webProvider
                if (item.browser) result.browser = true
                if (typeof item.containsChinese === 'boolean') result.containsChinese = item.containsChinese
                if (item.text && item.text.length <= 200000) result.text = item.text
                return result
            }).filter(item => item.url && item.url.length <= 300000)
            cache[key] = { timestamp: Date.now(), items: cachedItems }
            const entries = Object.entries(cache)
                .sort((a, b) => Number(b[1]?.timestamp || 0) - Number(a[1]?.timestamp || 0))
                .slice(0, CONFIG.SEARCH_CACHE_MAX_ENTRIES)
            localStorage.setItem(CONFIG.SEARCH_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)))
        } catch (error) {
            console.warn('[字幕搜索] 缓存保存失败：', error)
        }
    }

    function getSubtitlePreference() {
        try { return JSON.parse(localStorage.getItem(CONFIG.SUBTITLE_PREFERENCE_KEY) || 'null') } catch (error) { return null }
    }

    function rememberSubtitleSelection(keyword, item) {
        if (!item) return
        try {
            localStorage.setItem(CONFIG.SUBTITLE_PREFERENCE_KEY, JSON.stringify({
                keyword: normalizeSubtitleKeyword(keyword),
                source: item.source || '',
                name: item.name || '',
                url: item.url || '',
                timestamp: Date.now()
            }))
        } catch (error) {}
    }

    function subtitleMatchesPreference(item, preference, keyword) {
        if (!item || !preference) return false
        const compactKeyword = value => normalizeSubtitleKeyword(value).replace(/[\s_-]+/g, '')
        if (keyword && preference.keyword && compactKeyword(preference.keyword) !== compactKeyword(keyword)) return false
        if (preference.url && item.url === preference.url) return true
        return Boolean(preference.name && item.name === preference.name && preference.source === item.source)
    }

    function mergeSubtitleResults(target, items, keyword) {
        const seen = new Set(target.map(item => item.url || (item.source + '|' + item.name)))
        for (const item of items || []) {
            if (!subtitleResultMatchesKeyword(item, keyword)) continue
            const key = item.url || (item.source + '|' + item.name)
            if (!key || seen.has(key)) continue
            seen.add(key)
            target.push(item)
        }
        target.sort((a, b) => subtitleResultMatchScore(b, keyword) - subtitleResultMatchScore(a, keyword))
    }

    // ==================== 字幕解析模块 ====================
    function parseTime(t) {
        const [hms, ms] = t.split(/[,.]/);
        const [h, m, s] = hms.split(':');
        return (+h * 3600) + (+m * 60) + (+s) + (+ms / 1000);
    }

    async function parseSRT(text, offset = 0) {
        return text.replace(/\r/g, '').split(/\n\n+/).filter(Boolean).map(block => {
            const lines = block.split('\n');
            const timeLine = lines.find(l => l.includes(' --> '));
            if (!timeLine) return null;
            const [start, end] = timeLine.split(' --> ').map(parseTime);
            const textLines = lines.filter(l => !l.includes(' --> ') && !/^\d+$/.test(l));
            return { start: start + offset, end: end + offset, text: textLines.join('\n').trim() };
        }).filter(Boolean);
    }

    // ==================== 全局加速功能 ====================
    let globalSpeedInterval = null;

    function enableGlobalSpeed(speed = CONFIG.DEFAULT_SPEED) {
        if (globalSpeedInterval) clearInterval(globalSpeedInterval);
        globalSpeedInterval = setInterval(() => {
            document.querySelectorAll('video').forEach(video => {
                if (video.playbackRate !== speed && !video.paused) {
                    video.playbackRate = speed;
                }
            });
        }, 300);
        state.isAccelerating = true;
        showToast(`全局加速已启用：${speed}x`);
    }

    function disableGlobalSpeed() {
        if (globalSpeedInterval) {
            clearInterval(globalSpeedInterval);
            globalSpeedInterval = null;
        }
        state.isAccelerating = false;
        showToast('全局加速已关闭');
    }

    function toggleGlobalSpeed() {
        if (state.isAccelerating) disableGlobalSpeed();
        else enableGlobalSpeed(state.currentSpeed);
    }

    // ==================== 视频控制模块 ====================
    function shouldResumeBackgroundPlayback(video, guard) {
        return Boolean(guard && guard.wasPlayingBeforeHidden && video && video.paused && !video.ended);
    }

    function shouldKeepBackgroundPlayback(video, guard) {
        return Boolean(guard && guard.backgroundMode && guard.wasPlayingBeforeHidden && video && !video.ended);
    }

    const backgroundPlaybackGuards = new Set();
    let backgroundPlaybackLifecycleInstalled = false;
    let pageContextPauseGuardInstalled = false;

    function installPageContextPauseGuardBridge() {
        if (pageContextPauseGuardInstalled) return;
        pageContextPauseGuardInstalled = true;

        const patchPrototype = prototype => {
            if (!prototype || prototype.__avBackgroundPauseGuardInstalled || typeof prototype.pause !== 'function') return false;
            const originalPause = prototype.pause;
            const guardedPause = function () {
                if (this && this.dataset && this.dataset.avBackgroundKeepPlaying === '1' && !this.ended) {
                    try {
                        const playResult = this.play();
                        if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {});
                    } catch (error) {}
                    return;
                }
                return originalPause.apply(this, arguments);
            };
            Object.defineProperty(prototype, 'pause', { configurable: true, writable: true, value: guardedPause });
            Object.defineProperty(prototype, '__avBackgroundPauseGuardInstalled', { configurable: false, value: true });
            return true;
        };

        try {
            const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
            if (patchPrototype(pageWindow.HTMLMediaElement && pageWindow.HTMLMediaElement.prototype)) return;
        } catch (error) {}

        const source = `(() => {
            const prototype = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
            if (!prototype || prototype.__avBackgroundPauseGuardInstalled) return;
            const originalPause = prototype.pause;
            const guardedPause = function () {
                if (this && this.dataset && this.dataset.avBackgroundKeepPlaying === '1' && !this.ended) {
                    try {
                        const playResult = this.play();
                        if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {});
                    } catch (error) {}
                    return;
                }
                return originalPause.apply(this, arguments);
            };
            Object.defineProperty(prototype, 'pause', { configurable: true, writable: true, value: guardedPause });
            Object.defineProperty(prototype, '__avBackgroundPauseGuardInstalled', { configurable: false, value: true });
        })();`;

        try {
            const target = document.documentElement || document.head || document.body;
            if (!target) {
                pageContextPauseGuardInstalled = false;
                return;
            }
            const script = document.createElement('script');
            script.textContent = source;
            target.appendChild(script);
            script.remove();
        } catch (error) {
            pageContextPauseGuardInstalled = false;
        }
    }

    function isPageHidden() {
        return document.hidden || document.visibilityState === 'hidden';
    }

    function installBackgroundPlaybackLifecycle() {
        if (backgroundPlaybackLifecycleInstalled) return;
        backgroundPlaybackLifecycleInstalled = true;

        const handleVisibility = () => {
            if (isPageHidden()) {
                backgroundPlaybackGuards.forEach(guard => guard.enterBackground());
            } else {
                backgroundPlaybackGuards.forEach(guard => guard.leaveBackground());
            }
        };

        document.addEventListener('visibilitychange', handleVisibility, true);
        window.addEventListener('blur', () => {
            backgroundPlaybackGuards.forEach(guard => guard.enterBackground());
        }, true);
        window.addEventListener('focus', () => {
            if (!isPageHidden()) {
                backgroundPlaybackGuards.forEach(guard => guard.leaveBackground());
            }
        }, true);
    }

    function installBackgroundPlaybackGuard(video) {
        if (!video || video._avBackgroundPlaybackGuard) return;
        installBackgroundPlaybackLifecycle();
        installPageContextPauseGuardBridge();

        const guard = {
            video,
            wasPlayingBeforeHidden: !video.paused && !video.ended,
            lastKnownPlaying: !video.paused && !video.ended,
            backgroundMode: false,
            keepAliveTimer: null,
            enterBackground() {
                if (video.ended) return;
                // blur 和 visibilitychange 可能连续触发，不能因第二次触发时
                // 播放器已经被浏览器暂停而丢失“之前正在播放”的状态。
                if (this.backgroundMode && this.wasPlayingBeforeHidden) return;
                const wasPlaying = (!video.paused && !video.ended) || this.lastKnownPlaying;
                this.wasPlayingBeforeHidden = wasPlaying;
                this.backgroundMode = wasPlaying;
                if (wasPlaying) {
                    video.dataset.avBackgroundKeepPlaying = '1';
                    this.startKeepAlive();
                } else {
                    delete video.dataset.avBackgroundKeepPlaying;
                    this.stopKeepAlive();
                }
            },
            leaveBackground() {
                const shouldResume = this.backgroundMode && shouldResumeBackgroundPlayback(video, this);
                this.backgroundMode = false;
                delete video.dataset.avBackgroundKeepPlaying;
                this.stopKeepAlive();
                if (shouldResume) this.resume(false);
                this.wasPlayingBeforeHidden = false;
                this.lastKnownPlaying = !video.paused && !video.ended;
            },
            startKeepAlive() {
                if (this.keepAliveTimer) return;
                this.keepAliveTimer = setInterval(() => {
                    if (!shouldKeepBackgroundPlayback(video, this)) {
                        this.stopKeepAlive();
                        return;
                    }
                    if (video.paused) this.resume();
                }, 1000);
            },
            stopKeepAlive() {
                if (this.keepAliveTimer) {
                    clearInterval(this.keepAliveTimer);
                    this.keepAliveTimer = null;
                }
            },
            resume() {
                if (!shouldResumeBackgroundPlayback(video, this)) return;
                try {
                    const playResult = video.play();
                    if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {});
                } catch (error) {}
            },
            installPauseGuard() {
                try {
                    const originalPause = video.pause.bind(video);
                    video.pause = () => {
                        if (shouldKeepBackgroundPlayback(video, this)) {
                            this.resume();
                            return;
                        }
                        originalPause();
                    };
                } catch (error) {}
            },
            onPause() {
                const hidden = isPageHidden();
                const wasPlaying = this.lastKnownPlaying || this.backgroundMode;
                this.lastKnownPlaying = false;
                // 只在切到后台前确实处于播放状态时恢复，用户在前台手动暂停不会被改回播放。
                if ((hidden || this.backgroundMode) && wasPlaying && !video.ended) {
                    this.wasPlayingBeforeHidden = true;
                    this.backgroundMode = true;
                    video.dataset.avBackgroundKeepPlaying = '1';
                    this.startKeepAlive();
                    this.resume();
                }
            },
            onPlay() {
                this.lastKnownPlaying = true;
                // 后台续播成功后保留 backgroundMode，避免浏览器再次暂停时丢失续播意图。
                if (!this.backgroundMode) {
                    this.wasPlayingBeforeHidden = false;
                }
            },
            onEnded() {
                this.backgroundMode = false;
                this.wasPlayingBeforeHidden = false;
                this.lastKnownPlaying = false;
                delete video.dataset.avBackgroundKeepPlaying;
                this.stopKeepAlive();
            }
        };

        video._avBackgroundPlaybackGuard = guard;
        backgroundPlaybackGuards.add(guard);
        guard.installPauseGuard();
        video.addEventListener('pause', guard.onPause.bind(guard), true);
        video.addEventListener('play', guard.onPlay.bind(guard), true);
        video.addEventListener('ended', guard.onEnded.bind(guard), true);
    }

    function canBeControlled(video) {
        if (!video || video.tagName !== 'VIDEO') return false;
        const rect = video.getBoundingClientRect();
        if (rect.width < 100 || rect.height < 100) return false;
        if (video.videoWidth === 0) return false;
        if (video.readyState < 1) return false;
        return true;
    }

    function autoSelectSingleVideo() {
        if (state.currentVideo && canBeControlled(state.currentVideo)) return;
        const videos = Array.from(document.querySelectorAll('video')).filter(canBeControlled);
        if (videos.length === 1) {
            switchToVideo(videos[0]);
        } else if (videos.length > 1) {
            const playing = videos.find(v => !v.paused);
            if (playing) switchToVideo(playing);
        }
    }

    function switchToVideo(video) {
        if (state.currentVideo === video) return;
        if (state.currentVideo && !state.currentVideo._isIframe) {
            if (state.eventListeners.has(state.currentVideo)) {
                state.eventListeners.get(state.currentVideo).forEach(({ event, handler }) => {
                    state.currentVideo.removeEventListener(event, handler, true);
                });
                state.eventListeners.delete(state.currentVideo);
            }
            const oldOverlay = document.querySelector('.av-subtitle-overlay');
            if (oldOverlay) oldOverlay.remove();
        }

        state.currentVideo = video;
        if (video && !video._isIframe) {
            installBackgroundPlaybackGuard(video);
            video.dataset.avSelected = 'true';
            if (state.isAccelerating) video.playbackRate = state.currentSpeed;
            video.volume = state.currentVolume;

            const updateTime = debounce(() => {
                if (state.subtitleData.length > 0) updateSubtitleDisplay(video.currentTime);
            }, 30);

            video.addEventListener('timeupdate', updateTime, true);
            video.addEventListener('volumechange', () => {
                state.currentVolume = video.volume;
                updateVolumeDisplay();
            });
            state.eventListeners.set(video, [{ event: 'timeupdate', handler: updateTime }]);
            if (state.subtitleData.length > 0) createSubtitleOverlay(video);
        }
        updateRestoreBtnStyle(true);
        showToast('已接管视频控制');
    }

    // ==================== 字幕功能模块 ====================
    function createSubtitleOverlay(video) {
        if (video._isIframe) return null;
        const old = document.querySelector('.av-subtitle-overlay');
        if (old) old.remove();
        const overlay = document.createElement('div');
        overlay.className = 'av-subtitle-overlay';
        let parent = video.parentElement || document.body;
        if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
        parent.appendChild(overlay);
        applySubtitleStyle();
        return overlay;
    }

    function applySubtitleStyle() {
        const overlay = document.querySelector('.av-subtitle-overlay');
        if (!overlay) return;
        overlay.style.cssText = `
            position: absolute !important; bottom: 8% !important; left: 50% !important;
            transform: translateX(-50%) !important; width: auto !important;
            max-width: 90% !important; text-align: center !important;
            color: white !important; font-size: ${state.subtitleFontSize}px !important;
            background: rgba(0,0,0,${state.subtitleBgOpacity}) !important;
            padding: 8px 16px !important;
            border-radius: 8px !important; z-index: 9999 !important;
            pointer-events: none !important; white-space: pre-wrap !important;
            font-weight: ${state.subtitleStyle === 'bold' ? 'bold' : 'normal'} !important;
            text-shadow: ${state.subtitleStyle === 'stroke' ? '1px 1px 0 #000' : 'none'} !important;
        `;
    }

    function updateSubtitleDisplay(currentTime) {
        const overlay = document.querySelector('.av-subtitle-overlay');
        if (!overlay || state.subtitleData.length === 0) return;
        if (!state.subtitleEnabled) {
            overlay.style.display = 'none';
            return;
        }
        const time = currentTime + state.subtitleOffset;
        const subtitle = state.subtitleData.find(s => time >= s.start && time <= s.end);
        if (subtitle) {
            overlay.textContent = subtitle.text;
            overlay.style.display = 'block';
        } else {
            overlay.style.display = 'none';
        }
    }

    function adjustOffset(delta, reset = false) {
        if (reset) state.subtitleOffset = 0;
        else state.subtitleOffset += delta;
        const span = document.getElementById('av-offset-value');
        if (span) span.textContent = `${state.subtitleOffset > 0 ? '+' : ''}${state.subtitleOffset.toFixed(1)}s`;
        if (state.currentVideo && state.subtitleData.length > 0 && state.subtitleEnabled) {
            updateSubtitleDisplay(state.currentVideo.currentTime);
        }
    }

    function toggleSubtitle() {
        state.subtitleEnabled = !state.subtitleEnabled;
        const toggle = document.getElementById('av-zimu-toggle');
        if (toggle) toggle.classList.toggle('active', state.subtitleEnabled);
        const overlay = document.querySelector('.av-subtitle-overlay');
        if (overlay) overlay.style.display = state.subtitleEnabled ? 'block' : 'none';
        showToast(state.subtitleEnabled ? '字幕已开启' : '字幕已关闭');
    }

    function changeFontSize(delta) {
        const newSize = state.subtitleFontSize + delta;
        if (newSize >= 12 && newSize <= 48) {
            state.subtitleFontSize = newSize;
            const fontSizeSpan = document.getElementById('av-font-size');
            if (fontSizeSpan) fontSizeSpan.textContent = state.subtitleFontSize + 'px';
            applySubtitleStyle();
        }
    }

    function changeBgOpacity(delta) {
        let newOpacity = state.subtitleBgOpacity + delta;
        if (newOpacity >= 0 && newOpacity <= 1) {
            state.subtitleBgOpacity = Math.round(newOpacity * 10) / 10;
            const bgSpan = document.getElementById('av-bg-opacity-value');
            if (bgSpan) bgSpan.textContent = Math.round(state.subtitleBgOpacity * 100) + '%';
            applySubtitleStyle();
        }
    }

    function changeStyle(style) {
        state.subtitleStyle = style;
        applySubtitleStyle();
    }

    function clearSubtitle() {
        state.subtitleData = [];
        state.lastSubtitleIndex = -1;
        state.subtitleOffset = 0;

        const offsetSpan = document.getElementById('av-offset-value');
        if (offsetSpan) offsetSpan.textContent = '0.0s';

        const overlay = document.querySelector('.av-subtitle-overlay');
        if (overlay) overlay.remove();

        const toggle = document.getElementById('av-zimu-toggle');
        if (toggle) {
            state.subtitleEnabled = true;
            toggle.classList.add('active');
        }

        showToast('字幕已清除');
    }

    // ==================== 字幕搜索加载模块 ====================
    let subtitleList = null;
    let subtitleSearchSequence = 0;
    let subtitleSearchRefresh = null;

    function showSubtitleList(items) {
        if (subtitleList) subtitleList.remove();
        subtitleList = document.createElement('div');
        subtitleList.className = 'av-subtitle-list';
        const preference = getSubtitlePreference();
        const currentKeyword = getCurrentVideoID();

        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const estimatedHeight = Math.min(items.length * 55 + 60, viewportHeight * 0.7);

        let leftPos = 20;
        let topPos = viewportHeight - estimatedHeight - 20;
        if (topPos < 20) topPos = 20;
        if (leftPos + 400 > viewportWidth - 20) {
            leftPos = viewportWidth - 420;
            if (leftPos < 20) leftPos = 20;
        }

        subtitleList.style.left = leftPos + 'px';
        subtitleList.style.top = topPos + 'px';

        subtitleList.innerHTML = `<div class="av-list-title"><span>📋 选择字幕 (${items.length}条)</span><span class="av-list-close">✕</span></div>`;
        subtitleList.querySelector('.av-list-close').onclick = () => subtitleList.remove();

        items.forEach(item => {
            const div = document.createElement('div');
            div.className = 'av-list-item';
            div.dataset.subtitleKey = subtitleItemKey(item);
            if (subtitleMatchesPreference(item, preference, currentKeyword)) div.classList.add('selected');
            let displayName = item.name;
            let fullName = item.name;
            if (displayName.length > 60) displayName = displayName.substring(0, 57) + '...';
            const language = getSubtitleLanguageLabel(item);
            div.innerHTML = `<div class="av-list-item-info"><div class="av-list-item-source">${item.source}<span class="av-language-badge ${language.className}">${language.text}</span></div><div class="av-list-item-name" title="${fullName.replace(/"/g, '&quot;')}">${displayName}</div></div><span class="av-sub-action-group"><button class="av-dl-btn">↓ 下载</button><button class="av-115-sub-btn">存115</button></span>`;
            div.querySelector('.av-dl-btn').onclick = (e) => { e.stopPropagation(); downloadSubtitleFile(item.url, item.name); };
            div.querySelector('.av-115-sub-btn').onclick = (e) => { e.stopPropagation(); saveSubtitleItemTo115(item, e.currentTarget); };
            div.onclick = () => { rememberSubtitleSelection(currentKeyword, item); updateSubtitleSelectionHighlight(item); if (item.text) { state.subtitleData = parseSRT(item.text, state.subtitleOffset); if (state.currentVideo) createSubtitleOverlay(state.currentVideo); showToast('字幕狗字幕加载成功'); return; }
                    if (item.browser) { GM_openInTab(item.url, {active:true, insert:true}); return; }
                    loadRemoteSubtitle(item.url); subtitleList.remove(); };
            subtitleList.appendChild(div);
        });
        document.body.appendChild(subtitleList);

        setTimeout(() => {
            const closeHandler = (e) => {
                if (!subtitleList?.contains(e.target)) { subtitleList?.remove(); document.removeEventListener('click', closeHandler); }
            };
            document.addEventListener('click', closeHandler);
        }, 150);
    }

    function showSubtitlePreview(text, name) {
        const box=document.createElement('div'); box.className='av-subtitle-preview'; box.innerHTML='<div class="av-preview-head"><b>'+String(name||'字幕预览').replace(/[<>]/g,'')+'</b><button>关闭</button></div><pre></pre>';
        box.querySelector('pre').textContent=text; box.querySelector('button').onclick=()=>box.remove(); document.body.appendChild(box);
    }

    async function downloadSubtitleFile(url, name) {
        try {
            const blob = await new Promise((resolve, reject) => {
                requestAPI({ url: url, responseType: 'blob', onload: (r) => r.status === 200 ? resolve(r.response) : reject(), onerror: reject });
            });
            const downloadUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = downloadUrl;
            const baseName = String(name || 'subtitle')
                .replace(/[<>:"/\\|?*]/g, '_')
                .replace(/(?:\.(?:srt|vtt|ass|ssa|sup))+$/i, '')
                .trim() || 'subtitle';
            a.download = baseName + '.srt';
            a.click();
            URL.revokeObjectURL(downloadUrl);
            showToast('字幕下载成功');
        } catch (e) { showToast('下载失败'); }
    }

    async function getSubtitleTextFor115(item) {
        if (item && item.text) return String(item.text)
        const url = String(item && item.url || '')
        if (/^data:/i.test(url)) {
            const comma = url.indexOf(',')
            if (comma >= 0) return decodeURIComponent(url.slice(comma + 1))
        }
        if (!url) throw new Error('字幕没有可读取的地址')
        return await gmGetText(url)
    }

    function getSubtitleChineseOnly() {
        try { return localStorage.getItem(CONFIG.CHINESE_ONLY_KEY) === '1' } catch (error) { return false }
    }

    function setSubtitleChineseOnly(value) {
        try { localStorage.setItem(CONFIG.CHINESE_ONLY_KEY, value ? '1' : '0') } catch (error) {}
    }

    function subtitleHasChinese(text) {
        return /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(String(text || '').slice(0, 300000))
    }

    function getSubtitleLanguageLabel(item) {
        if (item && item.chineseStatus === 'checking') return { text: '检查中', className: 'checking' }
        if (item && item.containsChinese === true) return { text: '中文', className: 'chinese' }
        if (item && item.containsChinese === false) return { text: '非中文', className: 'non-chinese' }
        return { text: '未知', className: 'unknown' }
    }

    function ensureSubtitleLanguage(item) {
        if (!item) return Promise.resolve(null)
        if (typeof item.containsChinese === 'boolean') {
            item.chineseStatus = item.containsChinese ? 'chinese' : 'non-chinese'
            return Promise.resolve(item.containsChinese)
        }
        if (item.chineseStatus === 'checking' && item.chineseCheckPromise) return item.chineseCheckPromise
        if (item.chineseStatus === 'unknown') return Promise.resolve(null)
        item.chineseStatus = 'checking'
        item.chineseCheckPromise = getSubtitleTextFor115(item).then(text => {
            item.containsChinese = subtitleHasChinese(text)
            item.chineseStatus = item.containsChinese ? 'chinese' : 'non-chinese'
            return item.containsChinese
        }).catch(error => {
            item.containsChinese = null
            item.chineseStatus = 'unknown'
            item.chineseCheckError = error && error.message ? error.message : '读取字幕失败'
            return null
        })
        return item.chineseCheckPromise
    }

    function subtitleItemKey(item) {
        return String(item && item.url || (item && item.source || '') + '|' + (item && item.name || ''))
    }

    function updateSubtitleSelectionHighlight(item) {
        const key = subtitleItemKey(item)
        document.querySelectorAll('.av-result-item, .av-list-item').forEach(node => {
            node.classList.toggle('selected', node.dataset.subtitleKey === key)
        })
    }

    function getSubtitleBridge() {
        if (typeof window !== 'undefined' && typeof window.__missav115SaveSubtitle === 'function') {
            return window.__missav115SaveSubtitle
        }
        try {
            if (typeof unsafeWindow !== 'undefined' && typeof unsafeWindow.__missav115SaveSubtitle === 'function') {
                return unsafeWindow.__missav115SaveSubtitle
            }
        } catch (error) {}
        return null
    }

    async function saveSubtitleItemTo115(item, button) {
        const bridge = getSubtitleBridge()
        const code = getCurrentVideoID()
        if (typeof bridge !== 'function') {
            showToast('115同步模块尚未就绪，请刷新页面后重试')
            return
        }
        if (!code) {
            showToast('无法识别当前番号，不能定位115文件夹')
            return
        }
        if (button) {
            button.disabled = true
            button.dataset.originalText = button.textContent
            button.textContent = '读取…'
        }
        try {
            const text = await getSubtitleTextFor115(item)
            if (button) button.textContent = '转存…'
            const result = await bridge({ code: code, name: item && item.name, text: text })
            if (result.status === 'exists') showToast('115中已存在同名字幕：' + result.fileName)
            else showToast('字幕已存入115：' + result.folderName + '/' + result.fileName, 3500)
        } catch (error) {
            if (error && error.code === 'folder-missing') showToast('115没有找到同番号文件夹，请先下载视频', 3500)
            else if (error && error.type === 'auth') showToast('当前浏览器没有可用的115登录状态', 3500)
            else showToast('字幕转存115失败：' + (error && error.message ? error.message : '未知错误'), 4000)
        } finally {
            if (button) {
                button.disabled = false
                button.textContent = button.dataset.originalText || '存115'
                delete button.dataset.originalText
            }
        }
    }

    async function loadRemoteSubtitle(url) {
        showToast('正在加载字幕...');
        try {
            const content = await new Promise((resolve, reject) => {
                requestAPI({ url: url, onload: r => resolve(r.responseText), onerror: reject });
            });
            const parsed = await parseSRT(content, state.subtitleOffset);
            if (parsed.length === 0) throw new Error('解析失败');
            state.subtitleData = parsed;
            state.lastSubtitleIndex = -1;
            if (state.currentVideo) {
                createSubtitleOverlay(state.currentVideo);
                showToast(`字幕加载成功：${parsed.length} 条`);
                if (state.subtitleEnabled) updateSubtitleDisplay(state.currentVideo.currentTime);
            } else {
                showToast(`字幕已加载：${parsed.length} 条（请先播放视频）`);
            }
        } catch (e) { showToast('字幕加载失败'); }
    }

    async function searchSubtitle() {
        const searchId = ++subtitleSearchSequence
        const input = document.getElementById('av-search-input')
        const keyword = input?.value.trim() || getCurrentVideoID()
        if (!keyword) { showToast('请输入关键词或番号'); return }
        if (input) input.value = keyword
        const box = document.getElementById('av-result-list')
        if (!box) return
        box.classList.add('show')
        const cached = readSubtitleSearchCache(keyword)
        const all = []
        mergeSubtitleResults(all, cached, keyword)
        let searching = true

        const render = () => {
            if (searchId !== subtitleSearchSequence) return
            box.innerHTML = ''
            if (!all.length) {
                box.innerHTML = searching
                    ? '<div class="av-loading">🔍 搜索中，结果将按到达顺序显示...</div>'
                    : '<div class="av-empty">📭 未找到字幕</div>'
                return
            }
            const preference = getSubtitlePreference()
            const chineseOnly = getSubtitleChineseOnly()
            const pendingLanguageChecks = all.filter(item => item.chineseStatus === 'checking' || !item.chineseStatus).length
            const visibleItems = chineseOnly ? all.filter(item => item.containsChinese === true) : all
            all.forEach(item => {
                if (item.chineseStatus) return
                ensureSubtitleLanguage(item).then(() => {
                    if (searchId !== subtitleSearchSequence) return
                    saveSubtitleSearchCache(keyword, all)
                    render()
                })
            })
            if (chineseOnly && !visibleItems.length && pendingLanguageChecks) {
                box.innerHTML = '<div class="av-loading">正在读取字幕正文，筛选含中文的字幕…</div>'
                return
            }
            if (cached.length && searching) {
                const cacheNote = document.createElement('div')
                cacheNote.className = 'av-search-cache-note'
                cacheNote.textContent = chineseOnly
                    ? '正在检查字幕正文，只显示含中文的结果…'
                    : '已显示缓存结果，正在刷新其他来源…'
                box.appendChild(cacheNote)
            }
            if (chineseOnly && !visibleItems.length) {
                box.innerHTML = '<div class="av-empty">未检测到含中文的字幕</div>'
                return
            }
            visibleItems.slice(0, 20).forEach(item => {
                const d = document.createElement('div')
                d.className = 'av-result-item'
                d.dataset.subtitleKey = subtitleItemKey(item)
                if (subtitleMatchesPreference(item, preference, keyword)) d.classList.add('selected')
                const n = item.name || '字幕'
                const language = getSubtitleLanguageLabel(item)
                d.innerHTML = `<span class="av-result-source">${item.source}<span class="av-language-badge ${language.className}">${language.text}</span></span><span class="av-result-name" title="${n.replace(/"/g, '&quot;')}">${n.length > 50 ? n.slice(0, 47) + '...' : n}</span><button class="av-mini-btn av-preview-sub">预览</button><button class="av-mini-btn av-download-sub">↓</button><button class="av-mini-btn av-save-115">存115</button>`
                d.querySelector('.av-download-sub').onclick = e => {
                    e.stopPropagation()
                    downloadSubtitleFile(item.url, item.name)
                }
                d.querySelector('.av-preview-sub').onclick = async e => {
                    e.stopPropagation()
                    rememberSubtitleSelection(keyword, item)
                    updateSubtitleSelectionHighlight(item)
                    try { showSubtitlePreview(await getSubtitleTextFor115(item), item.name) } catch (_) { showToast('预览失败') }
                }
                d.querySelector('.av-save-115').onclick = e => {
                    e.stopPropagation()
                    saveSubtitleItemTo115(item, e.currentTarget)
                }
                d.onclick = () => {
                    rememberSubtitleSelection(keyword, item)
                    updateSubtitleSelectionHighlight(item)
                    if (item.text) {
                        state.subtitleData = parseSRT(item.text, state.subtitleOffset)
                        if (state.currentVideo) createSubtitleOverlay(state.currentVideo)
                        showToast('字幕加载成功')
                    } else {
                        loadRemoteSubtitle(item.url)
                    }
                }
                box.appendChild(d)
            })
        }

        subtitleSearchRefresh = render
        render()
        const jobs = [searchXunlei(keyword), searchSubDog(keyword), searchSubtitleCat(keyword)]
        await Promise.all(jobs.map(p => p.then(items => {
            if (searchId !== subtitleSearchSequence) return
            mergeSubtitleResults(all, items, keyword)
            render()
        }).catch(() => {})))
        if (searchId !== subtitleSearchSequence) return
        searching = false
        saveSubtitleSearchCache(keyword, all)
        render()
    }

    // ==================== UI更新函数 ====================
    function updateVolumeDisplay() {
        const display = document.getElementById('av-volume-value');
        if (display) display.textContent = Math.round(state.currentVolume * 100) + '%';
        const slider = document.getElementById('av-volume-slider');
        if (slider) slider.value = state.currentVolume;
    }

    function updateSpeedDisplay() {
        const display = document.getElementById('av-current-speed');
        if (display) display.textContent = state.currentSpeed.toFixed(1) + 'x';
    }

    function updateRestoreBtnStyle(hasVideo) {
        const btn = document.getElementById('av-restore-btn');
        if (btn) {
            if (hasVideo) { btn.classList.add('active'); btn.title = '视频已接管'; }
            else { btn.classList.remove('active'); btn.title = '显示视频助手'; }
        }
    }

    function autoFillSearchBox() {
        const searchInput = document.getElementById('av-search-input');
        if (searchInput && !searchInput.value.trim()) {
            const videoId = getCurrentVideoID() || (location.hostname.endsWith("115.com") ? get115VideoID() : "");
            if (videoId) searchInput.value = videoId;
        }
    }

    let autoSubtitleSearchStarted = false
    function autoOpenAndSearchSubtitle(attempt) {
        if (autoSubtitleSearchStarted) return
        const is115VideoPage = location.hostname.endsWith('115.com') && /\/web\/lixian\/master\/video\//i.test(location.pathname)
        const videoId = getCurrentVideoID() || (is115VideoPage ? get115VideoID() : '')
        if (!isValidVideoID(videoId)) {
            if ((attempt || 0) < 4) setTimeout(() => autoOpenAndSearchSubtitle((attempt || 0) + 1), 500)
            return
        }
        const panel = document.getElementById('av-main-panel')
        const restoreBtn = document.getElementById('av-restore-btn')
        const searchContent = document.getElementById('av-subtitle-search-content')
        const input = document.getElementById('av-search-input')
        if (!panel || !searchContent || !input) return
        autoSubtitleSearchStarted = true
        panel.classList.remove('hidden')
        // 右侧入口始终保留。部分站点会给 .hidden 追加全局样式，
        // 自动搜索失败或番号识别延迟时会导致视频控制入口一起消失。
        if (restoreBtn) {
            restoreBtn.classList.remove('hidden')
            restoreBtn.title = '打开视频助手（视频控制 / 字幕搜索）'
        }
        searchContent.classList.remove('collapsed')
        localStorage.setItem('av-collapse-subtitle-search', 'false')
        input.value = videoId
        setTimeout(() => searchSubtitle(), 80)
    }

    // ==================== 折叠面板功能 ====================
    function initCollapsibleSections() {
        const sections = ['video-control', 'subtitle-adjust', 'subtitle-search'];
        sections.forEach(id => {
            const header = document.getElementById(`av-${id}-header`);
            const content = document.getElementById(`av-${id}-content`);
            if (header && content) {
                const savedState = localStorage.getItem(`av-collapse-${id}`) !== 'false';
                if (!savedState) content.classList.add('collapsed');
                header.addEventListener('click', (e) => {
                    e.stopPropagation();
                    content.classList.toggle('collapsed');
                    localStorage.setItem(`av-collapse-${id}`, !content.classList.contains('collapsed'));
                });
            }
        });
    }

    // ==================== 列表页字幕探测 ====================
    let discoveryQueue = [];
    let isProcessingDiscovery = false;

    function updateCache(vid, hasSubtitle) {
        const cache = JSON.parse(localStorage.getItem(CONFIG.CACHE_KEY) || '{}');
        cache[vid] = { v: CONFIG.CACHE_VERSION, has: hasSubtitle, timestamp: Date.now() };
        localStorage.setItem(CONFIG.CACHE_KEY, JSON.stringify(cache));
    }

    function getCachedStatus(vid) {
        const cache = JSON.parse(localStorage.getItem(CONFIG.CACHE_KEY) || '{}');
        const entry = cache[vid];
        if (entry && entry.v === CONFIG.CACHE_VERSION) {
            const isValid = (Date.now() - entry.timestamp) < CONFIG.CACHE_EXPIRATION_DAYS * 86400000;
            if (isValid && entry.has !== undefined) return entry.has;
        }
        return null;
    }

    function applyResultToBtn(btn, has) {
        btn.textContent = has ? '有字幕' : '无字幕';
        btn.style.backgroundColor = has ? '#28a74500' : '#6c757d00';
    }

    async function processDiscoveryQueue() {
        if (discoveryQueue.length === 0) { isProcessingDiscovery = false; return; }
        isProcessingDiscovery = true;
        const task = discoveryQueue.shift();
        try {
            const data = await fetchSubtitleAPI(`https://api-shoulei-ssl.xunlei.com/oracle/subtitle?name=${encodeURIComponent(task.vid)}`);
            if (data.code === 0 && Array.isArray(data.data)) {
                const hasSubtitle = data.data.some(item => item.url && /\.(srt|vtt|ass)/i.test(item.url));
                updateCache(task.vid, hasSubtitle);
                applyResultToBtn(task.btn, hasSubtitle);
            } else {
                task.btn.textContent = '错误';
                task.btn.style.backgroundColor = '#dc3545';
            }
        } catch (e) {
            task.btn.textContent = '重试';
            task.btn.style.backgroundColor = '#ff9800';
            task.btn.onclick = () => { discoveryQueue.unshift(task); if (!isProcessingDiscovery) processDiscoveryQueue(); task.btn.onclick = null; };
        }
        setTimeout(processDiscoveryQueue, CONFIG.API_REQUEST_DELAY);
    }

    function addDiscoveryButton(card) {
        const link = card.querySelector('a');
        if (!link) return;
        const vid = parseVideoIDFromURL(link.href);
        if (!vid || !isValidVideoID(vid)) return;
        if (card.querySelector('.av-subtitle-badge')) return;
        const badge = document.createElement('div');
        badge.className = 'av-subtitle-badge';
        const cached = getCachedStatus(vid);
        if (cached !== null) {
            badge.textContent = cached ? '有字幕' : '无字幕';
            badge.style.backgroundColor = cached ? '#28a74500' : '#6c757d00';
        } else {
            badge.textContent = '探测中';
            badge.style.backgroundColor = '#007bff0';
            discoveryQueue.push({ vid, btn: badge });
            if (!isProcessingDiscovery) processDiscoveryQueue();
        }
        const container = card.querySelector('.card-img-top, .aspect-w-16, img, .poster')?.parentElement || card;
        if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
        container.appendChild(badge);
    }

    function initListPageDiscovery() {
        setTimeout(() => {
            document.querySelectorAll(CONFIG.VIDEO_CARD_SELECTOR).forEach(card => addDiscoveryButton(card));
        }, 1500);

        const observer = new MutationObserver((mutations) => {
            mutations.forEach(m => {
                m.addedNodes.forEach(node => {
                    if (node.nodeType === 1) {
                        if (node.matches?.(CONFIG.VIDEO_CARD_SELECTOR)) addDiscoveryButton(node);
                        else node.querySelectorAll?.(CONFIG.VIDEO_CARD_SELECTOR).forEach(addDiscoveryButton);
                    }
                });
            });
        });
        observer.observe(document.body, { childList: true, subtree: true });

        setInterval(() => {
            document.querySelectorAll(CONFIG.VIDEO_CARD_SELECTOR).forEach(card => {
                const link = card.querySelector('a');
                if (!link) return;
                const vid = parseVideoIDFromURL(link.href);
                if (!vid || !isValidVideoID(vid)) return;
                if (!card.querySelector('.av-subtitle-badge')) addDiscoveryButton(card);
            });
        }, 5000);
    }

    // ==================== 主面板创建 ====================
    function createPanel() {
        if (document.getElementById('av-main-panel')) return;

        // 可拖拽的恢复按钮
        const restoreBtn = document.createElement('div');
        restoreBtn.id = 'av-restore-btn';
        restoreBtn.innerHTML = '🎬';
        restoreBtn.title = '显示视频助手（可拖拽移动）';

        let restoreBtnDragging = false;
        let restoreBtnStartY = 0, restoreBtnStartX = 0;
        let restoreBtnStartTop = 0, restoreBtnStartLeft = 0;

        const savedRestoreTop = localStorage.getItem('av-restore-btn-top');
        const savedRestoreLeft = localStorage.getItem('av-restore-btn-left');
        if (savedRestoreTop && savedRestoreLeft) {
            restoreBtn.style.top = savedRestoreTop;
            restoreBtn.style.left = savedRestoreLeft;
            restoreBtn.style.right = 'auto';
            restoreBtn.style.transform = 'none';
        } else if (savedRestoreTop) {
            restoreBtn.style.top = savedRestoreTop;
            restoreBtn.style.transform = 'none';
        }

        restoreBtn.onmousedown = (e) => {
            e.stopPropagation();
            restoreBtnDragging = false;
            restoreBtnStartY = e.clientY;
            restoreBtnStartX = e.clientX;

            const rect = restoreBtn.getBoundingClientRect();
            restoreBtnStartTop = rect.top;
            restoreBtnStartLeft = rect.left;

            restoreBtn.classList.add('dragging');

            document.onmousemove = (moveEvent) => {
                if (Math.abs(moveEvent.clientY - restoreBtnStartY) > 3 ||
                    Math.abs(moveEvent.clientX - restoreBtnStartX) > 3) {
                    restoreBtnDragging = true;
                }

                if (restoreBtnDragging) {
                    let newTop = restoreBtnStartTop + (moveEvent.clientY - restoreBtnStartY);
                    let newLeft = restoreBtnStartLeft + (moveEvent.clientX - restoreBtnStartX);

                    newTop = Math.max(0, Math.min(newTop, window.innerHeight - restoreBtn.offsetHeight));
                    newLeft = Math.max(0, Math.min(newLeft, window.innerWidth - restoreBtn.offsetWidth));

                    restoreBtn.style.top = newTop + 'px';
                    restoreBtn.style.left = newLeft + 'px';
                    restoreBtn.style.right = 'auto';
                    restoreBtn.style.transform = 'none';
                }
            };

            document.onmouseup = () => {
                document.onmousemove = null;
                document.onmouseup = null;
                restoreBtn.classList.remove('dragging');

                if (restoreBtnDragging) {
                    localStorage.setItem('av-restore-btn-top', restoreBtn.style.top);
                    localStorage.setItem('av-restore-btn-left', restoreBtn.style.left);
                    setTimeout(() => { restoreBtnDragging = false; }, 100);
                }
            };
        };

        restoreBtn.onclick = (e) => {
            if (restoreBtnDragging) {
                e.stopPropagation();
                return;
            }
            const panel = document.getElementById('av-main-panel');
            if (panel) {
                panel.classList.remove('hidden');
                // 入口保留在侧边，方便随时再次打开视频控制和字幕搜索。
                restoreBtn.classList.remove('hidden');
                autoFillSearchBox();
            }
        };

        document.body.appendChild(restoreBtn);

        // 主面板 - 字幕调整直接嵌入
        const panel = document.createElement('div');
        panel.id = 'av-main-panel';
        panel.className = 'hidden';
        panel.innerHTML = `
            <div class="av-panel-header"><span>🎬 视频助手</span><button id="av-minimize">−</button></div>
            <div class="av-panel-body">
                <!-- 视频控制区 -->
                <div class="av-section">
                    <div class="av-section-header" id="av-video-control-header">
                        <span>▶ 视频控制</span>
                        <span class="av-toggle-icon">▼</span>
                    </div>
                    <div class="av-section-content" id="av-video-control-content">
                        <div class="av-control-row">
                            <button class="av-seek-btn" data-seek="-10">◀◀ 10s</button>
                            <button class="av-seek-btn" data-seek="-5">◀ 5s</button>
                            <button id="av-play-pause">▶ 播放</button>
                            <button class="av-seek-btn" data-seek="5">5s ▶</button>
                            <button class="av-seek-btn" data-seek="10">10s ▶▶</button>
                        </div>
                        <div class="av-control-row">
                            <span>🔊</span>
                            <input type="range" id="av-volume-slider" min="0" max="1" step="0.05" value="1">
                            <span id="av-volume-value">100%</span>
                            <span>⚡</span>
                            <button id="av-speed-toggle" class="av-speed-btn">${state.currentSpeed}x</button>
                            <button id="av-global-toggle" class="av-global-btn ${state.isAccelerating ? 'active' : ''}">🌍 全局加速</button>
                        </div>
                    </div>
                </div>

                <!-- 字幕调整区（嵌入主面板） -->
                <div class="av-section">
                    <div class="av-section-header" id="av-subtitle-adjust-header">
                        <span>📝 字幕调整</span>
                        <span class="av-toggle-icon">▼</span>
                    </div>
                    <div class="av-section-content" id="av-subtitle-adjust-content">
                        <div class="av-adjust-row">
                            <span>🔘 开关</span>
                            <div id="av-zimu-toggle" class="av-toggle-switch active"><div class="av-toggle-slider"></div></div>
                            <span style="margin-left: auto;">📊 偏移</span>
                            <button class="av-offset-btn" id="av-offset-minus">−</button>
                            <span id="av-offset-value">0.0s</span>
                            <button class="av-offset-btn" id="av-offset-plus">+</button>
                            <button id="av-offset-reset" class="av-reset-btn">重置</button>
                        </div>
                        <div class="av-adjust-row">
                            <span>🔤 字号</span>
                            <button class="av-size-btn" id="av-font-minus">−</button>
                            <span id="av-font-size">${state.subtitleFontSize}px</span>
                            <button class="av-size-btn" id="av-font-plus">+</button>
                            <select id="av-style-select">
                                <option value="none" ${state.subtitleStyle === 'none' ? 'selected' : ''}>无效果</option>
                                <option value="stroke" ${state.subtitleStyle === 'stroke' ? 'selected' : ''}>描边</option>
                                <option value="bold" ${state.subtitleStyle === 'bold' ? 'selected' : ''}>加粗</option>
                            </select>
                        </div>
                        <div class="av-adjust-row">
                            <span>🎨 背景</span>
                            <button class="av-size-btn" id="av-bg-minus">−</button>
                            <span id="av-bg-opacity-value">${Math.round(state.subtitleBgOpacity * 100)}%</span>
                            <button class="av-size-btn" id="av-bg-plus">+</button>
                            <span style="margin-left: auto; font-size: 11px; color: #9ca3af;">不透明度</span>
                        </div>
                        <div class="av-adjust-info">
                            <span>📋 当前字幕: ${state.subtitleData.length > 0 ? state.subtitleData.length + ' 条' : '未加载'}</span>
                            <button id="av-clear-subtitle" class="av-clear-btn" style="margin-left: auto; background:#ef4444; border:none; border-radius:6px; padding:4px 12px; color:white; cursor:pointer; font-size:11px;">🗑️ 清除</button>
                        </div>
                    </div>
                </div>

                <!-- 字幕搜索区 -->
                <div class="av-section">
                    <div class="av-section-header" id="av-subtitle-search-header">
                        <span>🔍 字幕搜索</span>
                        <span class="av-toggle-icon">▼</span>
                    </div>
                    <div class="av-section-content" id="av-subtitle-search-content">
                        <div class="av-search-row">
                            <input type="text" id="av-search-input" placeholder="输入番号或关键词（自动识别）">
                            <button id="av-search-btn" class="av-primary-btn">🔍 搜索</button>
                        </div>
                        <div class="av-subtitle-filter-row">
                            <label><input type="checkbox" id="av-chinese-only" ${getSubtitleChineseOnly() ? 'checked' : ''}> 只显示含中文字幕</label>
                            <span id="av-language-check-hint">结果会读取字幕正文判断语言</span>
                        </div>
                        <div id="av-result-list" class="av-result-list"></div>
                        <div class="av-hint">💡 提示：支持迅雷字幕搜索，自动识别番号</div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        // CSS样式
        const style = document.createElement('style');
        style.textContent = `
            /* 恢复按钮样式 */
            #av-restore-btn {
                position: fixed; right: 0; top: 50%; transform: translateY(-50%);
                width: 44px; height: 44px; background: linear-gradient(135deg, #4f46e5, #7c3aed);
                border-radius: 8px 0 0 8px; display: flex; align-items: center; justify-content: center;
                cursor: pointer; z-index: 999999; font-size: 22px; color: white;
                transition: all 0.3s; box-shadow: -2px 0 10px rgba(0,0,0,0.3);
                user-select: none; visibility: visible !important; opacity: 1 !important;
            }
            /* 不依赖宿主网页的 .hidden，避免入口被站点样式误隐藏。 */
            #av-restore-btn:not(.hidden) { display: flex !important; }
            #av-restore-btn:hover { width: 52px; }
            #av-restore-btn.active { background: linear-gradient(135deg, #4f46e5, #22c55e); }
            #av-restore-btn.dragging { transition: none !important; opacity: 0.8; cursor: grabbing; }

            /* 主面板样式 */
            #av-main-panel {
                position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
                width: min(420px, 90vw); max-width: 90vw;
                background: #1f2937; color: #e5e7eb; border-radius: 16px;
                box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); z-index: 999999;
                display: flex; flex-direction: column; max-height: 85vh; overflow: hidden;
                backdrop-filter: blur(2px);
            }
            #av-main-panel.hidden { display: none !important; }
            #av-main-panel:not(.hidden) { display: flex !important; visibility: visible !important; }

            /* 移动端适配 */
            @media (max-width: 768px) {
                #av-main-panel { top: auto; bottom: 20px; left: 50%; transform: translateX(-50%); width: 92vw; max-height: 80vh; border-radius: 20px; }
                #av-restore-btn { right: 10px; top: auto; bottom: 80px; transform: none; width: 48px; height: 48px; border-radius: 50%; font-size: 24px; }
                #av-restore-btn:hover { width: 48px; }
            }
            @media (max-width: 480px) {
                #av-main-panel { width: 95vw; bottom: 10px; max-height: 85vh; border-radius: 16px; }
                #av-restore-btn { right: 8px; bottom: 70px; width: 44px; height: 44px; font-size: 22px; }
                .av-section-header { padding: 10px 12px; font-size: 12px; }
                .av-section-content { padding: 10px; }
                .av-control-row { gap: 8px; margin-bottom: 10px; }
                .av-seek-btn, #av-play-pause, .av-speed-btn, .av-global-btn { padding: 5px 10px; font-size: 11px; }
                .av-search-row { gap: 8px; }
                #av-search-input { padding: 8px 12px; font-size: 12px; flex:1; }
                .av-primary-btn { padding: 8px 14px; font-size: 12px; }
                .av-adjust-row { gap: 8px; }
                .av-adjust-row span { font-size: 12px; }
                .av-offset-btn, .av-size-btn { width: 28px; height: 28px; font-size: 12px; }
            }

            /* 横屏模式 */
            @media (max-width: 896px) and (orientation: landscape) {
                #av-main-panel { max-height: 90vh; top: 50%; bottom: auto; transform: translate(-50%, -50%); width: 65vw; }
            }

            /* 桌面端大屏幕优化 */
            @media (min-width: 1200px) {
                #av-main-panel { width: 440px; max-width: 440px; }
                .av-panel-body { max-height: 70vh; }
            }

            .av-panel-header {
                padding: 14px 18px; background: #374151; border-radius: 16px 16px 0 0;
                display: flex; justify-content: space-between; align-items: center;
                cursor: move; user-select: none; font-weight: bold; font-size: 15px;
            }
            .av-panel-header:active { cursor: grabbing; }
            .av-panel-header button { background: none; border: none; color: white; font-size: 22px; cursor: pointer; padding: 0 8px; }
            .av-panel-header button:hover { color: #ef4444; }

            .av-panel-body { padding: 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; flex: 1; }

            .av-section {
                background: #374151;
                border-radius: 12px;
                overflow: hidden;
            }
            .av-section-header {
                padding: 12px 14px;
                background: #4b5563;
                font-weight: 600;
                font-size: 13px;
                cursor: pointer;
                display: flex;
                justify-content: space-between;
                align-items: center;
                transition: background 0.2s;
            }
            .av-section-header:hover {
                background: #5b6b7b;
            }
            .av-toggle-icon {
                font-size: 12px;
                transition: transform 0.3s;
            }
            .av-section-content {
                padding: 12px;
                transition: all 0.3s ease;
            }
            .av-section-content.collapsed {
                display: none;
            }

            .av-control-row { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
            .av-control-row:last-child { margin-bottom: 0; }
            .av-seek-btn, #av-play-pause, .av-speed-btn, .av-global-btn {
                background: #4b5563; border: none; color: white; padding: 6px 14px;
                border-radius: 8px; cursor: pointer; font-size: 12px;
                transition: all 0.2s;
            }
            .av-seek-btn:hover, .av-speed-btn:hover, .av-global-btn:hover {
                background: #6b7280;
                transform: translateY(-1px);
            }
            #av-play-pause { background: linear-gradient(135deg, #4f46e5, #7c3aed); font-weight: bold; }
            #av-play-pause:hover { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(79,70,229,0.3); }
            .av-speed-btn, .av-global-btn { background: #6b7280; }
            .av-global-btn.active { background: #22c55e; }
            .av-global-btn.active:hover { background: #16a34a; }
            #av-volume-slider { width: 100px; height: 4px; cursor: pointer; background: #4b5563; border-radius: 2px; }

            /* 字幕调整区域样式 */
            .av-adjust-row {
                display: flex;
                gap: 10px;
                align-items: center;
                margin-bottom: 12px;
                flex-wrap: wrap;
            }
            .av-adjust-row:last-child {
                margin-bottom: 0;
            }
            .av-adjust-row span {
                font-size: 13px;
            }
            .av-adjust-info {
                display: flex;
                align-items: center;
                justify-content: space-between;
                font-size: 12px;
                color: #9ca3af;
                padding-top: 8px;
                margin-top: 4px;
                border-top: 1px solid #4b5563;
            }

            .av-toggle-switch { width: 40px; height: 22px; background: #6b7280; border-radius: 11px; cursor: pointer; position: relative; transition: background 0.2s; }
            .av-toggle-switch.active { background: #4f46e5; }
            .av-toggle-slider { width: 18px; height: 18px; background: white; border-radius: 50%; position: absolute; top: 2px; left: 2px; transition: transform 0.2s; }
            .av-toggle-switch.active .av-toggle-slider { transform: translateX(18px); }

            .av-offset-btn, .av-size-btn { width: 32px; height: 32px; background: #4b5563; border: none; border-radius: 8px; color: white; cursor: pointer; font-size: 14px; transition: all 0.2s; }
            .av-offset-btn:hover, .av-size-btn:hover { background: #6b7280; transform: translateY(-1px); }
            .av-reset-btn { background: none; border: none; color: #9ca3af; cursor: pointer; font-size: 11px; padding: 4px 8px; }
            .av-reset-btn:hover { color: #fbbf24; }
            .av-clear-btn:hover { background: #dc2626 !important; transform: translateY(-1px); }

            #av-style-select { background: #374151; color: white; border: 1px solid #6b7280; border-radius: 6px; padding: 6px 8px; font-size: 12px; cursor: pointer; }

            .av-search-row { display: flex; gap: 10px; margin-bottom: 12px; }
            .av-subtitle-filter-row { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 8px; color:#cbd5e1; font-size:11px; }
            .av-subtitle-filter-row label { display:flex; align-items:center; gap:5px; cursor:pointer; }
            .av-subtitle-filter-row input { accent-color:#4f46e5; }
            #av-language-check-hint { color:#94a3b8; }
            #av-search-input { flex: 1; background: #374151; border: 1px solid #6b7280; border-radius: 10px; padding: 10px 14px; color: white; font-size: 13px; }
            #av-search-input:focus { outline: none; border-color: #4f46e5; box-shadow: 0 0 0 2px rgba(79,70,229,0.2); }
            .av-primary-btn { background: linear-gradient(135deg, #4f46e5, #7c3aed); border: none; border-radius: 10px; padding: 10px 20px; color: white; cursor: pointer; font-size: 13px; font-weight: 600; transition: all 0.2s; }
            .av-primary-btn:hover { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(79,70,229,0.3); }

            .av-result-list { max-height: 280px; overflow-y: auto; background: #374151; border-radius: 12px; display: none; width: 100%; margin-top: 8px; }
            .av-result-list.show { display: block; }
            .av-result-list::-webkit-scrollbar { width: 6px; }
            .av-result-list::-webkit-scrollbar-track { background: #4b5563; border-radius: 3px; }
            .av-result-list::-webkit-scrollbar-thumb { background: #4f46e5; border-radius: 3px; }
            .av-result-item { padding: 10px 12px; cursor: pointer; border-bottom: 1px solid #4b5563; display: flex; gap: 10px; align-items: center; transition: background 0.2s; }
            .av-result-item:hover { background: #4b5563; }
            .av-result-item.selected { background: #4f46e5; outline: 2px solid #a5b4fc; outline-offset: -2px; }
            .av-result-source { font-size: 11px; color: #9ca3af; min-width: 45px; flex-shrink: 0; display:flex; flex-direction:column; gap:3px; }
            .av-language-badge { display:inline-block; width:max-content; padding:1px 4px; border-radius:4px; font-size:9px; line-height:1.2; font-weight:700; }
            .av-language-badge.chinese { background:#166534; color:#bbf7d0; }
            .av-language-badge.non-chinese { background:#475569; color:#cbd5e1; }
            .av-language-badge.checking { background:#854d0e; color:#fef08a; }
            .av-language-badge.unknown { background:#7f1d1d; color:#fecaca; }
            .av-result-name { flex: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #e5e7eb; }
            .av-mini-btn { background: #4b5563; border: none; border-radius: 8px; padding: 4px 10px; color: white; cursor: pointer; font-size: 11px; flex-shrink: 0; transition: all 0.2s; }
            .av-mini-btn:hover { background: #6b7280; transform: translateY(-1px); }
            .av-search-cache-note { padding: 7px 12px; color: #93c5fd; background: #26364d; font-size: 11px; border-bottom: 1px solid #4b5563; }
            .av-loading, .av-empty { padding: 24px; text-align: center; color: #9ca3af; font-size: 13px; }
            .av-loading::before { content: "⏳"; margin-right: 8px; }
            .av-empty::before { content: "📭"; margin-right: 8px; }

            .av-hint { font-size: 10px; color: #6b7280; margin-top: 10px; text-align: center; }

            /* 列表页字幕探测小黄标 */
            .av-subtitle-badge {
                position: absolute; top: 8px; right: 8px; z-index: 10;
                padding: 3px 7px; font-size: 10px; border-radius: 4px;
                color: white; font-weight: bold; pointer-events: none;
                box-shadow: 0 1px 3px rgba(0,0,0,0.3);
            }

            /* 字幕列表弹窗 */
            .av-subtitle-list {
                position: fixed; background: #1f2937; color: white;
                max-height: 70vh; max-width: 90vw; min-width: 250px;
                width: auto; overflow-y: auto; overflow-x: hidden;
                padding: 14px; border-radius: 16px; z-index: 1000000;
                border: 1px solid #4b5563; box-shadow: 0 8px 30px rgba(0,0,0,0.4);
            }
            @media (max-width: 768px) {
                .av-subtitle-list {
                    max-width: 85vw; min-width: 280px;
                    left: 50% !important; transform: translateX(-50%);
                    bottom: auto !important; top: 50% !important;
                    transform: translate(-50%, -50%); max-height: 80vh;
                }
            }
            .av-list-title {
                padding: 8px 12px; border-bottom: 2px solid #4f46e5;
                margin-bottom: 12px; font-size: 14px; font-weight: bold;
                color: #e5e7eb; display: flex; justify-content: space-between;
                align-items: center;
            }
            .av-list-close {
                cursor: pointer; padding: 4px 10px; background: #4b5563;
                border-radius: 6px; font-size: 12px;
            }
            .av-list-close:hover { background: #ef4444; }
            .av-list-item {
                padding: 10px 14px; cursor: pointer; border-bottom: 1px solid #374151;
                display: flex; justify-content: space-between; align-items: center;
                font-size: 12px; gap: 14px; border-radius: 8px; margin: 4px 0;
            }
            .av-list-item:hover { background: #374151; }
            .av-list-item.selected { background: #4f46e5; outline: 2px solid #a5b4fc; outline-offset: -2px; }
            .av-list-item-info { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 3px; }
            .av-list-item-source { font-size: 10px; color: #9ca3af; }
            .av-list-item-name { font-size: 12px; color: #e5e7eb; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .av-dl-btn {
                background: linear-gradient(135deg, #4f46e5, #7c3aed);
                border: none; border-radius: 8px; padding: 5px 14px;
                color: white; cursor: pointer; font-size: 11px;
                font-weight: 600; flex-shrink: 0; transition: all 0.2s;
            }
            .av-dl-btn:hover { transform: scale(1.02); }
            .av-sub-action-group { display:flex; align-items:center; gap:5px; flex-shrink:0; }
            .av-115-sub-btn { background:#0ea5e9; border:0; border-radius:8px; padding:5px 10px; color:#082f49; cursor:pointer; font-size:11px; font-weight:700; }
            .av-115-sub-btn:hover { background:#38bdf8; }
            .av-115-sub-btn:disabled, .av-save-115:disabled { opacity:.55; cursor:wait; }

            .av-subtitle-preview { position:fixed; z-index:1000001; left:50%; top:8%; transform:translateX(-50%); width:min(850px,90vw); height:75vh; background:#111827; color:#e5e7eb; border:1px solid #4b5563; border-radius:12px; padding:12px; box-shadow:0 8px 30px rgba(0,0,0,.5); } .av-preview-head { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #4b5563; padding-bottom:8px; margin-bottom:8px; } .av-preview-head button { background:#ef4444; color:#fff; border:0; border-radius:6px; padding:5px 10px; cursor:pointer; } .av-subtitle-preview pre { height:calc(100% - 40px); overflow:auto; white-space:pre-wrap; font:12px/1.5 monospace; margin:0; }
            #av-toast {
                position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
                background: rgba(0,0,0,0.85); color: white; padding: 10px 18px;
                border-radius: 10px; z-index: 9999999; font-size: 13px;
                max-width: 85vw; word-break: break-word; pointer-events: none;
                transition: opacity 0.3s; white-space: nowrap; backdrop-filter: blur(8px);
            }
            @media (max-width: 480px) {
                .av-subtitle-preview { position:fixed; z-index:1000001; left:50%; top:8%; transform:translateX(-50%); width:min(850px,90vw); height:75vh; background:#111827; color:#e5e7eb; border:1px solid #4b5563; border-radius:12px; padding:12px; box-shadow:0 8px 30px rgba(0,0,0,.5); } .av-preview-head { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #4b5563; padding-bottom:8px; margin-bottom:8px; } .av-preview-head button { background:#ef4444; color:#fff; border:0; border-radius:6px; padding:5px 10px; cursor:pointer; } .av-subtitle-preview pre { height:calc(100% - 40px); overflow:auto; white-space:pre-wrap; font:12px/1.5 monospace; margin:0; }
            #av-toast { bottom: 15px; padding: 8px 14px; font-size: 12px;
                max-width: 90vw; white-space: normal; text-align: center; }
            }
        `;
        document.head.appendChild(style);

        // 面板拖拽
        let isDragging = false;
        let dragStartX = 0, dragStartY = 0;
        let panelStartLeft = 0, panelStartTop = 0;
        let wasCentered = true;

        const panelHeader = panel.querySelector('.av-panel-header');

        const savedPanelLeft = localStorage.getItem('av-panel-left');
        const savedPanelTop = localStorage.getItem('av-panel-top');
        if (savedPanelLeft && savedPanelTop) {
            panel.style.left = savedPanelLeft + 'px';
            panel.style.top = savedPanelTop + 'px';
            panel.style.transform = 'none';
            wasCentered = false;
        }

        panelHeader.addEventListener('mousedown', (e) => {
            if (e.target.closest('#av-minimize')) return;
            isDragging = true;
            dragStartX = e.clientX;
            dragStartY = e.clientY;

            const rect = panel.getBoundingClientRect();

            if (wasCentered) {
                panelStartLeft = rect.left;
                panelStartTop = rect.top;
                panel.style.left = panelStartLeft + 'px';
                panel.style.top = panelStartTop + 'px';
                panel.style.transform = 'none';
                wasCentered = false;
            } else {
                panelStartLeft = rect.left;
                panelStartTop = rect.top;
            }

            panel.style.transition = 'none';
            panel.style.cursor = 'grabbing';
            panelHeader.style.cursor = 'grabbing';
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!isDragging) return;

            let newLeft = panelStartLeft + (e.clientX - dragStartX);
            let newTop = panelStartTop + (e.clientY - dragStartY);

            const maxLeft = window.innerWidth - panel.offsetWidth;
            const maxTop = window.innerHeight - panel.offsetHeight;
            newLeft = Math.max(0, Math.min(newLeft, maxLeft));
            newTop = Math.max(0, Math.min(newTop, maxTop));

            panel.style.left = newLeft + 'px';
            panel.style.top = newTop + 'px';
            panel.style.right = 'auto';
        });

        document.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                panel.style.transition = '';
                panel.style.cursor = '';
                panelHeader.style.cursor = 'move';

                if (panel.style.left && panel.style.top) {
                    localStorage.setItem('av-panel-left', parseInt(panel.style.left));
                    localStorage.setItem('av-panel-top', parseInt(panel.style.top));
                }
            }
        });

        panelHeader.style.cursor = 'move';

        // 绑定UI事件
        document.getElementById('av-minimize').onclick = () => {
            panel.classList.add('hidden');
            restoreBtn.classList.remove('hidden');
        };

        document.getElementById('av-play-pause').onclick = () => {
            const video = state.currentVideo;
            if (!video) return showToast('未选择视频');
            if (video.paused) video.play();
            else video.pause();
        };

        document.querySelectorAll('.av-seek-btn').forEach(btn => {
            btn.onclick = () => {
                const video = state.currentVideo;
                if (!video) return showToast('未选择视频');
                const sec = parseInt(btn.dataset.seek);
                video.currentTime += sec;
                showToast(`${sec > 0 ? '前进' : '后退'} ${Math.abs(sec)}秒`);
            };
        });

        document.getElementById('av-volume-slider').oninput = (e) => {
            state.currentVolume = parseFloat(e.target.value);
            if (state.currentVideo) state.currentVideo.volume = state.currentVolume;
            updateVolumeDisplay();
        };

        document.getElementById('av-speed-toggle').onclick = () => {
            const speeds = [1, 1.5, 2, 3, 4, 5, 6, 8, 10];
            const currentIdx = speeds.indexOf(state.currentSpeed);
            const nextIdx = (currentIdx + 1) % speeds.length;
            state.currentSpeed = speeds[nextIdx];
            updateSpeedDisplay();
            document.getElementById('av-speed-toggle').textContent = state.currentSpeed + 'x';
            if (state.currentVideo && !state.currentVideo.paused) state.currentVideo.playbackRate = state.currentSpeed;
            showToast(`播放速度：${state.currentSpeed}x`);
        };

        document.getElementById('av-global-toggle').onclick = () => {
            toggleGlobalSpeed();
            document.getElementById('av-global-toggle').classList.toggle('active', state.isAccelerating);
        };

        // 字幕调整事件
        document.getElementById('av-zimu-toggle').onclick = toggleSubtitle;
        document.getElementById('av-offset-minus').onclick = () => adjustOffset(-0.5);
        document.getElementById('av-offset-plus').onclick = () => adjustOffset(0.5);
        document.getElementById('av-offset-reset').onclick = () => adjustOffset(0, true);

        document.getElementById('av-font-minus').onclick = () => {
            changeFontSize(-2);
            document.getElementById('av-font-size').textContent = state.subtitleFontSize + 'px';
        };
        document.getElementById('av-font-plus').onclick = () => {
            changeFontSize(2);
            document.getElementById('av-font-size').textContent = state.subtitleFontSize + 'px';
        };

        document.getElementById('av-bg-minus').onclick = () => {
            changeBgOpacity(-0.1);
            document.getElementById('av-bg-opacity-value').textContent = Math.round(state.subtitleBgOpacity * 100) + '%';
        };
        document.getElementById('av-bg-plus').onclick = () => {
            changeBgOpacity(0.1);
            document.getElementById('av-bg-opacity-value').textContent = Math.round(state.subtitleBgOpacity * 100) + '%';
        };

        document.getElementById('av-style-select').onchange = (e) => changeStyle(e.target.value);

        document.getElementById('av-clear-subtitle').onclick = clearSubtitle;

        // 字幕搜索事件
        document.getElementById('av-search-btn').onclick = searchSubtitle;
        document.getElementById('av-search-input').onkeypress = (e) => { if (e.key === 'Enter') searchSubtitle(); };
        document.getElementById('av-chinese-only').onchange = (e) => {
            setSubtitleChineseOnly(e.target.checked)
            if (subtitleSearchRefresh) subtitleSearchRefresh()
        };

        // 初始化折叠面板
        initCollapsibleSections();

        updateSpeedDisplay();
        updateVolumeDisplay();
        setTimeout(autoFillSearchBox, 500);
        setTimeout(() => autoOpenAndSearchSubtitle(0), 800);

        // 定时更新字幕状态显示
        setInterval(() => {
            const infoSpan = document.querySelector('#av-subtitle-adjust-content .av-adjust-info span');
            if (infoSpan) {
                infoSpan.innerHTML = `📋 当前字幕: ${state.subtitleData.length > 0 ? state.subtitleData.length + ' 条' : '未加载'}`;
            }
            const offsetSpan = document.getElementById('av-offset-value');
            if (offsetSpan) {
                offsetSpan.textContent = `${state.subtitleOffset > 0 ? '+' : ''}${state.subtitleOffset.toFixed(1)}s`;
            }
            const fontSizeSpan = document.getElementById('av-font-size');
            if (fontSizeSpan) {
                fontSizeSpan.textContent = state.subtitleFontSize + 'px';
            }
            const bgSpan = document.getElementById('av-bg-opacity-value');
            if (bgSpan) {
                bgSpan.textContent = Math.round(state.subtitleBgOpacity * 100) + '%';
            }
            const toggle = document.getElementById('av-zimu-toggle');
            if (toggle) {
                toggle.classList.toggle('active', state.subtitleEnabled);
            }
        }, 1000);
    }

    // ==================== 视频选择初始化 ====================
    function initVideoSelection() {
        const scanVideos = () => {
            const videos = Array.from(document.querySelectorAll('video')).filter(canBeControlled);
            autoSelectSingleVideo();

            videos.forEach(video => {
                if (!video.dataset.avInitialized) {
                    video.dataset.avInitialized = 'true';
                    installBackgroundPlaybackGuard(video);
                    video.addEventListener('play', () => {
                        if (!state.currentVideo) switchToVideo(video);
                        if (state.isAccelerating && video.playbackRate !== state.currentSpeed) {
                            video.playbackRate = state.currentSpeed;
                        }
                    }, true);
                    video.addEventListener('click', () => switchToVideo(video), true);
                }
            });
        };

        scanVideos();
        setInterval(scanVideos, 2000);

        const observer = new MutationObserver(() => scanVideos());
        observer.observe(document.body, { childList: true, subtree: true });
    }

    // ==================== 主入口 ====================
    let initialized = false;

    function is115UserPageForVideoAssistant() {
        return /^(?:www\.)?115\.com$/i.test(location.hostname)
    }

    function main() {
        if (initialized) return;
        initialized = true;

        // 115页面由“本地同步”侧边栏接管，不再显示视频控制/字幕搜索侧边栏。
        if (is115UserPageForVideoAssistant()) return;

        createPanel();
        initVideoSelection();
        initListPageDiscovery();
        enableGlobalSpeed(CONFIG.DEFAULT_SPEED);
        showToast('视频助手已加载（5倍速全局加速）');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', main);
    } else {
        setTimeout(main, 500);
    }

    window.addEventListener('beforeunload', () => {
        if (globalSpeedInterval) clearInterval(globalSpeedInterval);
    });
})();
