param([ValidateSet('inspect', 'configure', 'auth-errors', 'activate-oidc-signing', 'verify-oidc')][string]$Mode = 'inspect', [ValidateSet('all', 'indicators', 'sprintart')][string]$Project = 'all')
$ErrorActionPreference = 'Stop'
$originalIntegrationToken = $env:SUPABASE_ACCESS_TOKEN
try {
  if (-not $originalIntegrationToken) {
    # Read only the credential used by the current default Supabase CLI profile.
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class SupabaseIntegrationCredential {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct Credential {
    public uint Flags, Type;
    public string TargetName, Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize;
    public IntPtr CredentialBlob;
    public uint Persist, AttributeCount;
    public IntPtr Attributes;
    public string TargetAlias, UserName;
  }
  [DllImport("advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr credential);
  public static string Read() {
    IntPtr pointer;
    if (!CredRead("Supabase CLI:supabase", 1, 0, out pointer)) throw new Exception("Credencial da CLI não encontrada. Execute supabase login ou configure SUPABASE_ACCESS_TOKEN neste processo.");
    try {
      var credential = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
      var bytes = new byte[credential.CredentialBlobSize];
      Marshal.Copy(credential.CredentialBlob, bytes, 0, bytes.Length);
      return Encoding.UTF8.GetString(bytes);
    } finally { CredFree(pointer); }
  }
}
'@
    $env:SUPABASE_ACCESS_TOKEN = [SupabaseIntegrationCredential]::Read()
  }
  & node (Join-Path $PSScriptRoot 'configure-sprintart.mjs') "--$Mode" "--project=$Project"
  if ($LASTEXITCODE -ne 0) { throw 'A configuração da integração não foi concluída. Consulte o erro acima.' }
} finally {
  [Environment]::SetEnvironmentVariable('SUPABASE_ACCESS_TOKEN', $originalIntegrationToken, 'Process')
}
