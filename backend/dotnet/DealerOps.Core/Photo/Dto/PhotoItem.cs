using DealerOps.Core.Photo;

namespace DealerOps.Core.Photo.Dto;

public record PhotoItem(
    long Id,
    long VehicleId,
    string ContentType,
    PhotoPreset? Enhancement,
    string UploadedBy,
    DateTime CreatedAt);

/// <summary>
/// A photo of another dealership's vehicle in the shared inventory (DMS-22): the gallery fields
/// without the uploading member's username.
/// </summary>
public record SharedPhotoItem(
    long Id,
    long VehicleId,
    string ContentType,
    PhotoPreset? Enhancement,
    DateTime CreatedAt);
