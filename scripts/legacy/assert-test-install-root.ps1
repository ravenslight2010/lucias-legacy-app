function Assert-TestInstallRoot([string]$Path) {
  $fullPath = [IO.Path]::GetFullPath($Path).TrimEnd([IO.Path]::DirectorySeparatorChar)
  $tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd([IO.Path]::DirectorySeparatorChar)
  $driveRoot = [IO.Path]::GetPathRoot($tempRoot).TrimEnd([IO.Path]::DirectorySeparatorChar)
  $protectedRoot = "C:\runcalc"
  if ($tempRoot.Equals($driveRoot, [StringComparison]::OrdinalIgnoreCase) -or
      $tempRoot.Equals($protectedRoot, [StringComparison]::OrdinalIgnoreCase) -or
      $tempRoot.StartsWith($protectedRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Test mode requires a user temporary directory outside the machine installation tree."
  }
  if ($fullPath.Equals($tempRoot, [StringComparison]::OrdinalIgnoreCase) -or
      -not $fullPath.StartsWith($tempRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Test mode requires an installation root inside the current user's temporary directory."
  }
  if ($fullPath.Equals($protectedRoot, [StringComparison]::OrdinalIgnoreCase) -or
      $fullPath.StartsWith($protectedRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Test mode cannot target the machine installation tree."
  }

  $current = $tempRoot
  $parts = $fullPath.Substring($tempRoot.Length).TrimStart([IO.Path]::DirectorySeparatorChar) -split '[\\/]'
  foreach ($part in (@("") + $parts)) {
    if ($part) { $current = Join-Path $current $part }
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Test mode does not allow installation roots that pass through a symbolic link or junction."
      }
    }
  }
}
