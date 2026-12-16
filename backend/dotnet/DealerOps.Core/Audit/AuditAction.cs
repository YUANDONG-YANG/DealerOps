namespace DealerOps.Core.Audit;

/// <summary>
/// Audit actions. LOGIN and LOGIN_FAILED are sign-in attempts on APP_USER; CHECK is an ad
/// compliance check run and EXPORT an ad TXT export, both on LISTING; EXPORT on CUSTOMER (entity id 0)
/// is the owner's customer CSV export (CRM-17). SHARE is a vehicle shared to social media or copied
/// as a link (SHOP-10). RETURN puts a sold vehicle back into inventory (DMS-25). TEST_DRIVE
/// records that a customer drove a vehicle, which claims nothing (CRM-22).
/// </summary>
public enum AuditAction { Create, Update, Sell, Link, Unlink, Note, Delete, Login, LoginFailed, Check, Export, Share, Return, TestDrive }
