using DealerOps.Core.Common.Exceptions;

namespace DealerOps.Core.Photo;

/// <summary>
/// Content sniffing shared by the file attachments (DLR-06, CRM-18): a PDF is recognized by its
/// header; images reuse the photo decoder, which accepts JPEG and PNG only. The file name and the
/// type the browser sent are never trusted.
/// </summary>
public static class AttachmentContentType
{
    public const string Pdf = "application/pdf";

    /// <summary>The stored content type of an uploaded file.</summary>
    /// <returns>application/pdf, image/jpeg or image/png; null for any other content.</returns>
    public static string? Detect(PhotoEnhancer images, byte[] data)
    {
        if (data.Length >= 5 && data[0] == '%' && data[1] == 'P' && data[2] == 'D' && data[3] == 'F' && data[4] == '-')
            return Pdf;
        try
        {
            return images.DetectContentType(data);
        }
        catch (ApiException)
        {
            return null;
        }
    }
}
