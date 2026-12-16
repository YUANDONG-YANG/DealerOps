using DealerOps.Core.Audit;
using DealerOps.Core.Common.Tenant;
using DealerOps.Core.Community;
using DealerOps.Core.Compliance;
using DealerOps.Core.Customer;
using DealerOps.Core.Dealer;
using DealerOps.Core.Lead;
using DealerOps.Core.Listing;
using DealerOps.Core.Notifications;
using DealerOps.Core.Payment;
using DealerOps.Core.Photo;
using DealerOps.Core.Vehicle;
using DealerOps.Core.WorkOrder;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace DealerOps.Core.Data;

public class AppDbContext : DbContext
{
    private long? _tenantDealerId;

    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<AppUserEntity> AppUsers => Set<AppUserEntity>();
    public DbSet<DealerEntity> Dealers => Set<DealerEntity>();
    public DbSet<DealerAttachmentEntity> DealerAttachments => Set<DealerAttachmentEntity>();
    public DbSet<MembershipEntity> Memberships => Set<MembershipEntity>();
    public DbSet<VehicleEntity> Vehicles => Set<VehicleEntity>();
    public DbSet<CustomerEntity> Customers => Set<CustomerEntity>();
    public DbSet<CustomerVehicleEntity> CustomerVehicles => Set<CustomerVehicleEntity>();
    public DbSet<CustomerAttachmentEntity> CustomerAttachments => Set<CustomerAttachmentEntity>();
    public DbSet<LeadEntity> Leads => Set<LeadEntity>();
    public DbSet<LeadNoteEntity> LeadNotes => Set<LeadNoteEntity>();
    public DbSet<ListingEntity> Listings => Set<ListingEntity>();
    public DbSet<ComplianceCheckEntity> ComplianceChecks => Set<ComplianceCheckEntity>();
    public DbSet<AuditEventEntity> AuditEvents => Set<AuditEventEntity>();
    public DbSet<VehiclePhotoEntity> VehiclePhotos => Set<VehiclePhotoEntity>();
    public DbSet<WorkOrderEntity> WorkOrders => Set<WorkOrderEntity>();
    public DbSet<VehiclePaymentEntity> VehiclePayments => Set<VehiclePaymentEntity>();
    public DbSet<VehicleSaleReturnEntity> VehicleSaleReturns => Set<VehicleSaleReturnEntity>();
    public DbSet<VehicleSaleFeeEntity> VehicleSaleFees => Set<VehicleSaleFeeEntity>();
    public DbSet<VehicleTestDriveEntity> VehicleTestDrives => Set<VehicleTestDriveEntity>();
    public DbSet<NotificationEntity> Notifications => Set<NotificationEntity>();
    public DbSet<RuleOverrideEntity> RuleOverrides => Set<RuleOverrideEntity>();
    public DbSet<CustomRuleEntity> CustomRules => Set<CustomRuleEntity>();
    public DbSet<CommunityChannelEntity> CommunityChannels => Set<CommunityChannelEntity>();
    public DbSet<CommunityMessageEntity> CommunityMessages => Set<CommunityMessageEntity>();

    public void SetTenantDealerId(long? dealerId) => _tenantDealerId = dealerId;

    protected override void OnModelCreating(ModelBuilder mb)
    {
        base.OnModelCreating(mb);

        ConfigureVehicle(mb);
        ConfigureCustomer(mb);
        ConfigureListing(mb);
        ConfigureCompliance(mb);
        ConfigureLead(mb);
        ConfigureWorkOrder(mb);
        ConfigurePayment(mb);
        ConfigureSaleFee(mb);
        ConfigureTestDrive(mb);
        ConfigurePhoto(mb);
        ConfigureDealer(mb);
        ConfigureAudit(mb);
        ConfigureCommunity(mb);

        ApplyTenantFilters(mb);
    }

    private static void ConfigureVehicle(ModelBuilder mb)
    {
        mb.Entity<VehicleEntity>(e =>
        {
            e.HasIndex(v => new { v.DealerId, v.Vin }).IsUnique().HasDatabaseName("uk_vehicle_vin");
            e.Property(v => v.Source).HasConversion(new EnumSnakeCaseConverter<VehicleSource>()).HasMaxLength(32);
            e.Property(v => v.ConditionCode).HasConversion(new EnumSnakeCaseConverter<ConditionCode>()).HasMaxLength(24);
            e.Property(v => v.TitleStatus).HasConversion(new EnumSnakeCaseConverter<VehicleTitleStatus>()).HasMaxLength(16);
            e.Property(v => v.SoldTitleStatus).HasConversion(new EnumSnakeCaseConverter<VehicleTitleStatus>()).HasMaxLength(16);
            e.Property(v => v.SoldConditionCode).HasConversion(new EnumSnakeCaseConverter<ConditionCode>()).HasMaxLength(24);
            e.Property(v => v.BodyType).HasConversion(new EnumSnakeCaseConverter<VehicleBodyType>()).HasMaxLength(16);
            e.Property(v => v.FuelType).HasConversion(new EnumSnakeCaseConverter<FuelType>()).HasMaxLength(16);
            e.Property(v => v.Status).HasConversion(new EnumSnakeCaseConverter<VehicleStatus>()).HasMaxLength(16);
        });
        // Same schema as the CREATE TABLE in Program.cs, for a database built by EnsureCreated (DMS-25).
        mb.Entity<VehicleSaleReturnEntity>(e =>
        {
            e.Property(r => r.DealerId).IsRequired();
            e.Property(r => r.Reason).HasConversion(new EnumSnakeCaseConverter<SaleReturnReason>()).HasMaxLength(24);
            e.Property(r => r.SoldTitleStatus).HasConversion(new EnumSnakeCaseConverter<VehicleTitleStatus>()).HasMaxLength(16);
            e.Property(r => r.SoldConditionCode).HasConversion(new EnumSnakeCaseConverter<ConditionCode>()).HasMaxLength(24);
            e.HasIndex(r => new { r.DealerId, r.VehicleId }).HasDatabaseName("idx_vehicle_sale_return_vehicle");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(r => r.DealerId)
                .HasConstraintName("fk_vehicle_sale_return_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(r => r.VehicleId)
                .HasConstraintName("fk_vehicle_sale_return_vehicle").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureCustomer(ModelBuilder mb)
    {
        mb.Entity<CustomerVehicleEntity>(e =>
        {
            // Unlinked rows are kept, so uniqueness covers only active links: active_vehicle_id is
            // NULL once deleted_at is set, and MySQL allows many NULLs in a unique index.
            e.Property(cv => cv.ActiveVehicleId)
                .HasComputedColumnSql("(CASE WHEN deleted_at IS NULL THEN vehicle_id END)", stored: true);
            e.HasIndex(cv => cv.ActiveVehicleId).IsUnique().HasDatabaseName("uk_cv_active_vehicle");
            e.HasIndex(cv => cv.VehicleId).HasDatabaseName("idx_cv_vehicle");
        });
        mb.Entity<CustomerEntity>(e =>
            e.Property(c => c.Status).HasConversion(new EnumSnakeCaseConverter<CustomerStatus>()).HasMaxLength(16));
        // Same schema as the CREATE TABLE in Program.cs, for a database built by EnsureCreated (CRM-18).
        mb.Entity<CustomerAttachmentEntity>(e =>
        {
            e.Property(a => a.DealerId).IsRequired();
            e.HasIndex(a => new { a.DealerId, a.CustomerId }).HasDatabaseName("idx_customer_attachment_customer");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(a => a.DealerId)
                .HasConstraintName("fk_customer_attachment_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<CustomerEntity>().WithMany().HasForeignKey(a => a.CustomerId)
                .HasConstraintName("fk_customer_attachment_customer").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureListing(ModelBuilder mb)
    {
        mb.Entity<ListingEntity>(e =>
        {
            e.HasIndex(l => l.VehicleId).IsUnique().HasDatabaseName("uk_listing_vehicle");
            e.Property(l => l.AdKind).HasConversion(new EnumSnakeCaseConverter<AdKind>()).HasMaxLength(16);
            e.Property(l => l.Medium).HasConversion(new EnumSnakeCaseConverter<AdMedium>()).HasMaxLength(32);
            e.Property(l => l.Status).HasConversion(new EnumSnakeCaseConverter<ListingStatus>()).HasMaxLength(32);
        });
    }

    private static void ConfigureCompliance(ModelBuilder mb)
    {
        mb.Entity<ComplianceCheckEntity>(e =>
        {
            e.Property(c => c.AiStatus).HasConversion(new EnumSnakeCaseConverter<AiStatus>()).HasMaxLength(24);
            e.Property(c => c.Recommendation).HasConversion(new EnumSnakeCaseConverter<Recommendation>()).HasMaxLength(32);
        });
    }

    private static void ConfigureLead(ModelBuilder mb)
    {
        mb.Entity<LeadEntity>(e =>
        {
            e.Property(l => l.DealerId).IsRequired();
            e.Property(l => l.Stage).HasConversion(new EnumSnakeCaseConverter<LeadStage>()).HasMaxLength(16);
            e.HasIndex(l => new { l.DealerId, l.Stage }).HasDatabaseName("idx_lead_dealer_stage");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(l => l.DealerId)
                .HasConstraintName("fk_lead_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<CustomerEntity>().WithMany().HasForeignKey(l => l.CustomerId)
                .HasConstraintName("fk_lead_customer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(l => l.VehicleId)
                .HasConstraintName("fk_lead_vehicle").OnDelete(DeleteBehavior.Restrict);
        });
        mb.Entity<LeadNoteEntity>(e =>
        {
            e.Property(n => n.DealerId).IsRequired();
            e.HasIndex(n => n.LeadId).HasDatabaseName("idx_lead_note_lead");
            e.HasOne<LeadEntity>().WithMany().HasForeignKey(n => n.LeadId)
                .HasConstraintName("fk_lead_note_lead").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureSaleFee(ModelBuilder mb)
    {
        mb.Entity<VehicleSaleFeeEntity>(e =>
        {
            e.Property(f => f.DealerId).IsRequired();
            e.HasIndex(f => new { f.DealerId, f.VehicleId }).HasDatabaseName("idx_vehicle_sale_fee_vehicle");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(f => f.DealerId)
                .HasConstraintName("fk_vehicle_sale_fee_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(f => f.VehicleId)
                .HasConstraintName("fk_vehicle_sale_fee_vehicle").OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigureTestDrive(ModelBuilder mb)
    {
        mb.Entity<VehicleTestDriveEntity>(e =>
        {
            e.Property(t => t.DealerId).IsRequired();
            e.HasIndex(t => new { t.DealerId, t.VehicleId }).HasDatabaseName("idx_vehicle_test_drive_vehicle");
            e.HasIndex(t => new { t.DealerId, t.CustomerId }).HasDatabaseName("idx_vehicle_test_drive_customer");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(t => t.DealerId)
                .HasConstraintName("fk_vehicle_test_drive_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(t => t.VehicleId)
                .HasConstraintName("fk_vehicle_test_drive_vehicle").OnDelete(DeleteBehavior.Cascade);
            e.HasOne<CustomerEntity>().WithMany().HasForeignKey(t => t.CustomerId)
                .HasConstraintName("fk_vehicle_test_drive_customer").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigurePayment(ModelBuilder mb)
    {
        mb.Entity<VehiclePaymentEntity>(e =>
        {
            e.Property(p => p.DealerId).IsRequired();
            e.Property(p => p.Method).HasConversion(new EnumSnakeCaseConverter<PaymentMethod>()).HasMaxLength(16);
            e.HasIndex(p => new { p.DealerId, p.VehicleId }).HasDatabaseName("idx_vehicle_payment_vehicle");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(p => p.DealerId)
                .HasConstraintName("fk_vehicle_payment_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(p => p.VehicleId)
                .HasConstraintName("fk_vehicle_payment_vehicle").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureWorkOrder(ModelBuilder mb)
    {
        mb.Entity<WorkOrderEntity>(e =>
        {
            e.Property(w => w.DealerId).IsRequired();
            e.Property(w => w.Status).HasConversion(new EnumSnakeCaseConverter<WorkOrderStatus>()).HasMaxLength(16);
            e.HasIndex(w => new { w.DealerId, w.VehicleId, w.Status }).HasDatabaseName("idx_work_order_vehicle");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(w => w.DealerId)
                .HasConstraintName("fk_work_order_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(w => w.VehicleId)
                .HasConstraintName("fk_work_order_vehicle").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigurePhoto(ModelBuilder mb)
    {
        mb.Entity<VehiclePhotoEntity>(e =>
        {
            e.Property(p => p.DealerId).IsRequired();
            e.Property(p => p.Enhancement).HasConversion(new EnumSnakeCaseConverter<PhotoPreset>()).HasMaxLength(16);
            e.HasIndex(p => new { p.DealerId, p.VehicleId }).HasDatabaseName("idx_vehicle_photo_vehicle");
            e.HasOne<DealerEntity>().WithMany().HasForeignKey(p => p.DealerId)
                .HasConstraintName("fk_vehicle_photo_dealer").OnDelete(DeleteBehavior.Restrict);
            e.HasOne<VehicleEntity>().WithMany().HasForeignKey(p => p.VehicleId)
                .HasConstraintName("fk_vehicle_photo_vehicle").OnDelete(DeleteBehavior.Restrict);
        });
    }

    private static void ConfigureDealer(ModelBuilder mb)
    {
        mb.Entity<AppUserEntity>(e =>
        {
            e.HasIndex(u => u.Username).IsUnique().HasDatabaseName("uk_user_username");
            e.HasIndex(u => u.Email).IsUnique().HasDatabaseName("uk_app_user_email");
            e.HasIndex(u => u.Phone).IsUnique().HasDatabaseName("uk_app_user_phone");
            e.Property(u => u.Role).HasConversion(
                new ValueConverter<AppRole, string>(
                    v => v.Value,
                    v => AppRole.FromValue(v)!))
                .HasMaxLength(32);
        });

        mb.Entity<MembershipEntity>(e =>
        {
            e.HasIndex(m => new { m.DealerId, m.Username }).IsUnique().HasDatabaseName("uk_membership");
            e.Property(m => m.DealerRole).HasConversion(new EnumSnakeCaseConverter<DealerRole>()).HasMaxLength(16);
            // Seed rows that predate DMS-26 omit the column, so the database supplies the default.
            e.Property(m => m.SharedInventoryAccess).HasDefaultValue(false);
        });
    }

    // Community rows belong to no dealership, so they carry no tenant query filter (COMM-09).
    private static void ConfigureCommunity(ModelBuilder mb)
    {
        mb.Entity<CommunityChannelEntity>(e =>
            e.HasIndex(c => c.Name).IsUnique().HasDatabaseName("uk_community_channel_name"));
        mb.Entity<CommunityMessageEntity>(e =>
            e.HasIndex(m => new { m.ChannelId, m.Id }).HasDatabaseName("idx_community_message_channel"));
    }

    private static void ConfigureAudit(ModelBuilder mb)
    {
        mb.Entity<AuditEventEntity>(e =>
        {
            e.Property(a => a.EntityType).HasConversion(new EnumSnakeCaseConverter<EntityType>()).HasMaxLength(32);
            e.Property(a => a.Action).HasConversion(new EnumSnakeCaseConverter<AuditAction>()).HasMaxLength(32);
        });
    }

    private void ApplyTenantFilters(ModelBuilder mb)
    {
        // Fail closed: a request with no dealership must not read every dealership (SEC-05).
        // Admin services do not query these tables; they stay on dealer, membership, and app_user.
        mb.Entity<VehicleEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<CustomerEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<CustomerVehicleEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<CustomerAttachmentEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<ListingEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<ComplianceCheckEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<LeadEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<LeadNoteEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<WorkOrderEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<VehiclePhotoEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<VehicleSaleReturnEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<VehiclePaymentEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId && e.DeletedAt == null);
        mb.Entity<VehicleSaleFeeEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
        mb.Entity<VehicleTestDriveEntity>().HasQueryFilter(e => _tenantDealerId != null && e.DealerId == _tenantDealerId);
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        ApplyTimestamps();
        AutoAssignTenantId();
        BumpVersions();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken ct = default)
    {
        ApplyTimestamps();
        AutoAssignTenantId();
        BumpVersions();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, ct);
    }

    // Entities carry an int Version guarded by [ConcurrencyCheck]; EF does not advance it on its own,
    // so without this bump every stored version stays 0 and VERSION_CONFLICT can never fire.
    private void BumpVersions()
    {
        foreach (var entry in ChangeTracker.Entries())
        {
            if (entry.State != EntityState.Modified) continue;
            if (entry.Properties.FirstOrDefault(p => p.Metadata.Name == "Version") is not { } version) continue;
            if (version.CurrentValue is int current) version.CurrentValue = current + 1;
        }
    }

    private void ApplyTimestamps()
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries())
        {
            if (entry.State == EntityState.Added)
            {
                if (entry.Properties.FirstOrDefault(p => p.Metadata.Name == "CreatedAt") is { } created)
                    created.CurrentValue = now;
                if (entry.Properties.FirstOrDefault(p => p.Metadata.Name == "UpdatedAt") is { } updated)
                    updated.CurrentValue = now;
                if (entry.Properties.FirstOrDefault(p => p.Metadata.Name == "LinkedAt") is { } linked)
                    linked.CurrentValue = now;
            }
            else if (entry.State == EntityState.Modified)
            {
                if (entry.Properties.FirstOrDefault(p => p.Metadata.Name == "UpdatedAt") is { } updated)
                    updated.CurrentValue = now;
            }
        }
    }

    private void AutoAssignTenantId()
    {
        var dealerId = TenantContext.Get()?.TenantDealerId;
        if (dealerId == null) return;

        foreach (var entry in ChangeTracker.Entries<ITenantOwned>())
        {
            if (entry.State == EntityState.Added && entry.Entity.DealerId == null)
                entry.Entity.DealerId = dealerId;
        }
    }
}
