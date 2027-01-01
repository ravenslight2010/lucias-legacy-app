# A listener can be ready before Caddy has generated its internal CA. A
# loopback TLS handshake triggers issuance without changing system trust.
function Invoke-LegacyLocalHttpsProbe([int]$TimeoutMilliseconds = 3000) {
  $request = [System.Net.HttpWebRequest]::Create("https://localhost/")
  $request.Method = "HEAD"
  $request.Proxy = $null
  $request.AllowAutoRedirect = $false
  $request.Timeout = $TimeoutMilliseconds
  $request.ReadWriteTimeout = $TimeoutMilliseconds
  $request.ServerCertificateValidationCallback = [System.Net.Security.RemoteCertificateValidationCallback]{
    param($sender, $certificate, $chain, $sslPolicyErrors)
    return $sender.RequestUri.IsLoopback
  }

  $response = $null
  try {
    $response = $request.GetResponse()
    return $true
  } catch [System.Net.WebException] {
    if ($_.Exception.Response) {
      $_.Exception.Response.Close()
      return $true
    }
    return $false
  } finally {
    if ($response) { $response.Close() }
    $request.Abort()
  }
}
