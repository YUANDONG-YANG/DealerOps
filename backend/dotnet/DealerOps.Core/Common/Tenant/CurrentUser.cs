using DealerOps.Core.Dealer;

namespace DealerOps.Core.Common.Tenant;

/// <param name="DealerRole">The caller's role inside the bound dealership; null for the admin and unbound users.</param>
/// <param name="SharedInventoryAllowed">A sales member the owner or a manager let see other dealerships' inventory (DMS-26).</param>
public record CurrentUser(string Username, AppRole? Role, long? TenantDealerId, DealerRole? DealerRole = null,
    bool SharedInventoryAllowed = false)
{
    /// <summary>Whether the caller may open other dealerships' inventory: the owner, a manager, or an allowed sales member (DMS-21, DMS-26).</summary>
    public bool SeesSharedInventory =>
        DealerRole is Dealer.DealerRole.Owner or Dealer.DealerRole.Manager
        || (DealerRole == Dealer.DealerRole.Sales && SharedInventoryAllowed);
}
