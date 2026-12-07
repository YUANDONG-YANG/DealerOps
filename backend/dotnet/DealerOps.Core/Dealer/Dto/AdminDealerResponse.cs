namespace DealerOps.Core.Dealer.Dto;

/// <summary>
/// The platform admin's view of a dealership: the shared profile plus the admin-only registration
/// details (DLR-01–DLR-06). The owner's own profile stays a plain <see cref="DealerResponse"/>.
/// </summary>
public record AdminDealerResponse(
    long Id,
    string LegalName,
    string? ContactPhone,
    string? ContactEmail,
    string? ContactAddress,
    string? LogoDataUrl,
    bool Active,
    long StaffCount,
    int Version,
    string? DealerNumber,
    string? HstNumber,
    string? MailingAddress,
    int? EmployeeCount,
    string? AdminNotes,
    int AttachmentCount)
    : DealerResponse(Id, LegalName, ContactPhone, ContactEmail, ContactAddress, LogoDataUrl, Active, StaffCount, Version);
