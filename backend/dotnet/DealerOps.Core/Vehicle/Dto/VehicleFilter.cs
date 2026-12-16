using DealerOps.Core.Listing;

namespace DealerOps.Core.Vehicle.Dto;

public record VehicleFilter(
    string? Q,
    VehicleStatus? Status,
    ConditionCode? Condition,
    VehicleBodyType? BodyType,
    string? Make,
    string? Model,
    int? ModelYear,
    bool UnlinkedOnly = false,
    AdKind? AdKind = null,
    AdMedium? Medium = null,
    string? CheckStatus = null,
    BuyerSiteFilter? BuyerSite = null,
    string? Sort = null,
    bool OpenWorkOrdersOnly = false,
    VehicleSource? Source = null,
    string? SourceOther = null,
    // The title a sold vehicle was sold with (DMS-31); the Deal page filters on it.
    VehicleTitleStatus? SoldTitle = null);
