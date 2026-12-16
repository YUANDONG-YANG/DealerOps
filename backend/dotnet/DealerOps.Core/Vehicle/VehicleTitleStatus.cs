namespace DealerOps.Core.Vehicle;

/// <summary>
/// The title a vehicle carries. It is recorded twice for a vehicle that is bought and sold: the
/// purchase title on the DMS record, and the sell title on the deal, because a vehicle can be
/// bought AS_IS and sold CLEAN after reconditioning.
/// </summary>
public enum VehicleTitleStatus
{
    Clean,
    Salvage,
    Rebuilt,
    AsIs
}
