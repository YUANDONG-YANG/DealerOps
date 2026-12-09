namespace DealerOps.Core.Customer;

/// <summary>
/// Where a customer stands with the dealership (CRM-19): TEST_DRIVE after a test drive, PURCHASED
/// once they bought. Customers created before CRM-19, or from a lead, have no status (null).
/// </summary>
public enum CustomerStatus { TestDrive, Purchased }
