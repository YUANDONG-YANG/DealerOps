namespace DealerOps.Core.Customer.Dto;

public record CustomerAttachmentItem(
    long Id,
    long CustomerId,
    string FileName,
    string ContentType,
    long SizeBytes,
    string UploadedBy,
    DateTime CreatedAt);
