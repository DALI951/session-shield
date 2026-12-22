using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using SessionShield.Models;

namespace SessionShield.Services;

public static class ConfigService
{
    private static readonly string ConfigDir =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "SessionShield");

    private static readonly string ConfigPath = Path.Combine(ConfigDir, "config.json");

    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true };

    public static AppConfig Load()
    {
        try
        {
            if (File.Exists(ConfigPath))
            {
                var json = File.ReadAllText(ConfigPath);
                return JsonSerializer.Deserialize<AppConfig>(json) ?? new AppConfig();
            }
        }
        catch
        {
            // Return fresh config if unreadable
        }
        return new AppConfig();
    }

    public static void Save(AppConfig config)
    {
        Directory.CreateDirectory(ConfigDir);
        var json = JsonSerializer.Serialize(config, JsonOptions);
        File.WriteAllText(ConfigPath, json);
    }

    public static bool HasMasterPassword(AppConfig config) =>
        !string.IsNullOrWhiteSpace(config.PasswordHash) && !string.IsNullOrWhiteSpace(config.PasswordSalt);

    public static void SetMasterPassword(AppConfig config, string password)
    {
        byte[] salt = RandomNumberGenerator.GetBytes(16);
        byte[] hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
        config.PasswordSalt = Convert.ToBase64String(salt);
        config.PasswordHash = Convert.ToBase64String(hash);
        Save(config);
    }

    public static bool VerifyMasterPassword(AppConfig config, string password)
    {
        if (!HasMasterPassword(config)) return false;
        try
        {
            byte[] salt = Convert.FromBase64String(config.PasswordSalt);
            byte[] expectedHash = Convert.FromBase64String(config.PasswordHash);
            byte[] actualHash = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
            return CryptographicOperations.FixedTimeEquals(expectedHash, actualHash);
        }
        catch
        {
            return false;
        }
    }
}
