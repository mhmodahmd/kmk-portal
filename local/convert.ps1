# Converts one uploaded file. Called by local/convert.mjs, never by hand.
#   -Kind word|excel|powerpoint : Office file -> PDF (installed Microsoft Office, macros off, read-only)
#   -Kind ocr                   : PDF or picture -> text (Windows' own Arabic/English recognition)
# The id of the Office process started here is written to -PidFile, so only that one is ever stopped.
param([Parameter(Mandatory)][string]$Kind, [Parameter(Mandatory)][string]$In, [Parameter(Mandatory)][string]$Out, [Parameter(Mandatory)][string]$PidFile, [int]$MaxPages = 30)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Start-Office($progId, $exe) {
    $before = @(Get-CimInstance Win32_Process -Filter "Name='$exe'" | ForEach-Object { $_.ProcessId })
    $app = New-Object -ComObject $progId
    $mine = @(Get-CimInstance Win32_Process -Filter "Name='$exe'" | Where-Object { $before -notcontains $_.ProcessId -and $_.CommandLine -match 'Embedding|automation' })
    if ($mine.Count -eq 1) { Set-Content -Path $PidFile -Value $mine[0].ProcessId -Encoding ascii }
    return $app
}

function Convert-Word {
    $app = Start-Office 'Word.Application' 'WINWORD.EXE'
    try {
        $app.Visible = $false; $app.DisplayAlerts = 0; $app.AutomationSecurity = 3
        # a wrong password makes a protected file fail at once instead of showing a window
        $docs = $app.Documents
        $doc = $docs.GetType().InvokeMember('Open', 'InvokeMethod', $null, $docs, @($In, $false, $true, $false, 'x-none'))
        $doc.ExportAsFixedFormat($Out, 17)
        $doc.Close([ref]0)
    } finally { $app.Quit([ref]0); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
}

function Convert-Excel {
    $app = Start-Office 'Excel.Application' 'EXCEL.EXE'
    try {
        $app.Visible = $false; $app.DisplayAlerts = $false; $app.AutomationSecurity = 3; $app.AskToUpdateLinks = $false
        $book = $app.Workbooks.Open($In, 0, $true, 5, 'x-none')
        $book.ExportAsFixedFormat(0, $Out)
        $book.Close($false)
    } finally { $app.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
}

function Convert-PowerPoint {
    # PowerPoint runs as one program only: if the user has it open, leave it alone and try again later.
    if (Get-Process POWERPNT -ErrorAction SilentlyContinue) { throw 'BUSY: PowerPoint is open' }
    $app = Start-Office 'PowerPoint.Application' 'POWERPNT.EXE'
    try {
        $app.AutomationSecurity = 3
        $deck = $app.Presentations.Open($In, -1, 0, 0)
        $deck.SaveAs($Out, 32)
        $deck.Close()
    } finally { if ($app.Presentations.Count -eq 0) { $app.Quit() }; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
}

function Read-Text {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    [void][Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    [void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    [void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
    $methods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
    $opTask = ($methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $actTask = ($methods | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
    function Wait-Op($op, $type) { $t = $opTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(-1); $t.Result }
    function Wait-Act($a) { $t = $actTask.Invoke($null, @($a)); [void]$t.Wait(-1) }

    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'ar-SA'))
    if (-not $engine) { throw 'Arabic text recognition is not installed in Windows' }
    $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension

    # Windows returns the words of a line from left to right. An Arabic line reads from the right,
    # except that neighbouring Latin words and numbers keep their own left-to-right order.
    function Join-Line($line) {
        if ($line.Text -notmatch '[\u0600-\u06FF]') { return $line.Text }
        $words = @($line.Words | Sort-Object { - $_.BoundingRect.X } | ForEach-Object { $_.Text })
        $out = New-Object System.Collections.Generic.List[string]
        $at = -1
        foreach ($w in $words) {
            if ($w -match '[\u0600-\u06FF]') { $at = -1; $out.Add($w) }
            elseif ($at -ge 0) { $out.Insert($at, $w) }
            else { $at = $out.Count; $out.Add($w) }
        }
        return ($out -join ' ')
    }

    function Read-Stream($stream) {
        $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
        $big = [Math]::Max($dec.PixelWidth, $dec.PixelHeight)
        $scale = [Math]::Min(1.0, [Math]::Min($max, 4000) / $big)
        $tr.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($dec.PixelWidth * $scale))
        $tr.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($dec.PixelHeight * $scale))
        $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr,
                [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $res = Wait-Op ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
        $bmp.Dispose()
        ($res.Lines | ForEach-Object { Join-Line $_ }) -join "`n"
    }

    $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($In)) ([Windows.Storage.StorageFile])
    $text = New-Object System.Collections.Generic.List[string]
    if ($In -like '*.pdf') {
        $pdf = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
        for ($i = 0; $i -lt [Math]::Min($pdf.PageCount, $MaxPages); $i++) {
            $page = $pdf.GetPage($i)
            $mem = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
            $opt = New-Object Windows.Data.Pdf.PdfPageRenderOptions
            $opt.DestinationWidth = 2000
            Wait-Act ($page.RenderToStreamAsync($mem, $opt))
            $text.Add((Read-Stream $mem))
            $mem.Dispose(); $page.Dispose()
        }
    } else {
        $s = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $text.Add((Read-Stream $s)); $s.Dispose()
    }
    [IO.File]::WriteAllText($Out, ($text -join "`n"), (New-Object System.Text.UTF8Encoding $false))
}

try {
    switch ($Kind) {
        'word' { Convert-Word }
        'excel' { Convert-Excel }
        'powerpoint' { Convert-PowerPoint }
        'ocr' { Read-Text }
        default { throw "Unknown kind $Kind" }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
