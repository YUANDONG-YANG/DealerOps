namespace DealerOps.Core.Dealer.Dto;

public record DealerAttachmentItem(
    long Id,
    long DealerId,
    string FileName,
    string ContentType,
    long SizeBytes,
    string UploadedBy,
    DateTime CreatedAt);
