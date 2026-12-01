param(
    [int]$Port = 5500
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $root) { $root = (Get-Location).Path }

$videosDir = Join-Path $root 'assets\videos'
New-Item -ItemType Directory -Force -Path $videosDir | Out-Null

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()

Write-Host "VIVEKVISUALS Studio Server running at http://localhost:$Port/" -ForegroundColor Green
Write-Host "Upload Videos Tool: http://localhost:$Port/upload-videos.html" -ForegroundColor Cyan

$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.png'  = 'image/png'
    '.webp' = 'image/webp'
    '.mp4'  = 'video/mp4'
    '.webm' = 'video/webm'
    '.mov'  = 'video/quicktime'
    '.svg'  = 'image/svg+xml'
    '.json' = 'application/json; charset=utf-8'
}

function Send-Json {
    param($Response, [int]$StatusCode, [string]$Json)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
    $Response.StatusCode = $StatusCode
    $Response.ContentType = 'application/json; charset=utf-8'
    $Response.ContentLength64 = $bytes.Length
    $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Get-SafeFileName {
    param([string]$RawName, [string]$DefaultExt)
    $base = [System.IO.Path]::GetFileNameWithoutExtension($RawName)
    $ext = [System.IO.Path]::GetExtension($RawName).ToLower()
    if ([string]::IsNullOrWhiteSpace($ext)) { $ext = $DefaultExt }
    $cleanBase = ($base -replace '[^a-zA-Z0-9_-]', '-').Trim('-')
    if ([string]::IsNullOrWhiteSpace($cleanBase)) { $cleanBase = 'video' }
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
    return "$cleanBase-$stamp$ext"
}

while ($listener.IsListening) {
    try {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response
        $path = $req.Url.AbsolutePath

        if ($req.HttpMethod -eq 'GET' -and $path -eq '/api/health') {
            Send-Json -Response $res -StatusCode 200 -Json '{"ok":true,"mode":"local-studio"}'
            $res.Close()
            continue
        }

        if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/upload-file') {
            $rawName = $req.Headers['X-File-Name']
            if ([string]::IsNullOrWhiteSpace($rawName)) { $rawName = 'upload.mp4' }
            $rawName = [Uri]::UnescapeDataString($rawName)
            $safeName = Get-SafeFileName -RawName $rawName -DefaultExt '.mp4'
            $destPath = Join-Path $videosDir $safeName

            $fs = [System.IO.File]::Create($destPath)
            try {
                $req.InputStream.CopyTo($fs)
            } finally {
                $fs.Close()
            }

            $relUrl = "assets/videos/$safeName"
            $sizeBytes = (Get-Item $destPath).Length
            $escaped = $relUrl.Replace('\', '/').Replace('"', '\"')
            Send-Json -Response $res -StatusCode 200 -Json "{`"ok`":true,`"path`":`"$escaped`",`"size`":$sizeBytes}"
            $res.Close()
            continue
        }

        if ($req.HttpMethod -eq 'POST' -and $path -eq '/api/save-videos') {
            $sr = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $body = $sr.ReadToEnd()
            $sr.Close()

            # Validate JSON before writing
            $parsed = $body | ConvertFrom-Json
            $pretty = ConvertTo-Json -InputObject @($parsed) -Depth 5
            if ($null -eq $parsed -or $parsed.Count -eq 0) {
                $pretty = '[]'
            } elseif ($parsed.Count -eq 1 -and -not $pretty.TrimStart().StartsWith('[')) {
                $pretty = "[$pretty]"
            }

            $header = "// Auto-managed by VIVEKVISUALS Upload Studio`r`nwindow.VIVEK_VIDEOS = "
            $content = $header + $pretty + ";`r`n"
            $videosJsPath = Join-Path $root 'videos.js'
            [System.IO.File]::WriteAllText($videosJsPath, $content, [System.Text.UTF8Encoding]::new($false))

            Send-Json -Response $res -StatusCode 200 -Json '{"ok":true}'
            $res.Close()
            continue
        }

        # Static file serving with byte-range streaming for MP4/WebM
        $rel = [Uri]::UnescapeDataString($path.TrimStart('/'))
        if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
        $file = Join-Path $root ($rel -replace '/', '\')

        if (Test-Path $file -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($file).ToLower()
            $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
            $res.AddHeader('Accept-Ranges', 'bytes')
            $res.AddHeader('Cache-Control', 'no-cache')

            $fi = Get-Item $file
            $len = $fi.Length
            $range = $req.Headers['Range']

            if ($range -match 'bytes=(\d+)-(\d*)') {
                $start = [long]$Matches[1]
                $end = if ($Matches[2]) { [long]$Matches[2] } else { [Math]::Min($start + 2097151, $len - 1) }
                if ($end -ge $len) { $end = $len - 1 }
                $count = $end - $start + 1
                $res.StatusCode = 206
                $res.AddHeader('Content-Range', "bytes $start-$end/$len")
                $res.ContentLength64 = $count
                $fs = [System.IO.File]::OpenRead($file)
                try {
                    $fs.Seek($start, [System.IO.SeekOrigin]::Begin) | Out-Null
                    $buf = New-Object byte[] $count
                    $read = $fs.Read($buf, 0, $count)
                    $res.OutputStream.Write($buf, 0, $read)
                } finally {
                    $fs.Close()
                }
            } else {
                $res.ContentLength64 = $len
                $fs = [System.IO.File]::OpenRead($file)
                try {
                    $fs.CopyTo($res.OutputStream)
                } finally {
                    $fs.Close()
                }
            }
        } else {
            $res.StatusCode = 404
        }
        $res.Close()
    } catch {
        try { $res.Close() } catch {}
    }
}
