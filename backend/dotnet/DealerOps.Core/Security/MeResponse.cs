namespace DealerOps.Core.Security;

/// <summary>The signed-in user's profile and bound dealership, returned by GET and PATCH /me.</summary>
public record MeResponse(
    string Username,
    string? DisplayName,
    string? Role,
    long? DealerId,
    string? DealerLegalName,
    string? DealerContactPhone,
    string? DealerContactEmail,
    string? DealerContactAddress,
    string? DealerLogoDataUrl,
    // GST/HST registration number printed on the invoice (DMS-30).
    string? DealerHstNumber,
    // Caller's own contact + how they got into the system. SignInMethod is "google" when the
    // account was provisioned without a password hash and "password" otherwise; the frontend
    // uses it on the profile page to tell the user which sign-in to keep working.
    string? Email,
    string? Phone,
    string SignInMethod,
    // Extra identity claims lifted from the Google ID token (openid email profile scope). All
    // null for a password-only account; the UI uses them for avatar / name split / locale.
    string? GivenName,
    string? FamilyName,
    string? AvatarUrl,
    string? Locale,
    // OWNER, MANAGER or SALES inside the bound dealership; null for the admin and unbound users.
    DealerOps.Core.Dealer.DealerRole? DealerRole,
    // Whether the DMS shows the Other dealerships view: the owner, a manager, or an allowed sales member (DMS-26).
    bool SharedInventoryAccess = false);
