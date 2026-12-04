Add-Type -AssemblyName System.Drawing

$size = 1024
$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::Transparent)

$radius = [int]($size * 0.22)
$rect = New-Object System.Drawing.Rectangle(0, 0, ($size - 1), ($size - 1))
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$diameter = $radius * 2
$path.AddArc($rect.X, $rect.Y, $diameter, $diameter, 180, 90)
$path.AddArc(($rect.Right - $diameter), $rect.Y, $diameter, $diameter, 270, 90)
$path.AddArc(($rect.Right - $diameter), ($rect.Bottom - $diameter), $diameter, $diameter, 0, 90)
$path.AddArc($rect.X, ($rect.Bottom - $diameter), $diameter, $diameter, 90, 90)
$path.CloseFigure()

$bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(22, 21, 18))
$g.FillPath($bg, $path)

$border = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(192, 113, 74), ($size * 0.022))
$g.DrawPath($border, $path)

$font = New-Object System.Drawing.Font('Segoe UI Semibold', ($size * 0.56), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$format = New-Object System.Drawing.StringFormat
$format.Alignment = [System.Drawing.StringAlignment]::Center
$format.LineAlignment = [System.Drawing.StringAlignment]::Center
$textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 239, 230))
$textRect = New-Object System.Drawing.RectangleF(0, ($size * -0.02), $size, $size)
$g.DrawString('r', $font, $textBrush, $textRect, $format)

$dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(192, 113, 74))
$g.FillEllipse($dotBrush, ($size * 0.60), ($size * 0.66), ($size * 0.10), ($size * 0.10))

$outDir = 'D:\lan-folder-share\r-drive\src-tauri\icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$sourcePath = Join-Path $outDir 'source.png'
$g.Dispose()
$bmp.Save($sourcePath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output "icon source written: $sourcePath ($((Get-Item $sourcePath).Length) bytes)"
