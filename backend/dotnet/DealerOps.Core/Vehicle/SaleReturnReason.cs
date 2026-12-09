namespace DealerOps.Core.Vehicle;

/// <summary>Why a sold vehicle went back into inventory (DMS-25). OTHER needs a note.</summary>
public enum SaleReturnReason { CustomerReturn, FinancingNotApproved, DealCancelled, DataEntryError, Other }
