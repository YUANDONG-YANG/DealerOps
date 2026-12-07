using DealerOps.Core.Compliance.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.Compliance;

[ApiController]
[Route("api/v1/admin/compliance-rules")]
[Authorize]
/// <summary>Platform-admin endpoints that list and edit ad compliance rules, built-in and admin-defined.</summary>
public class ComplianceRuleController : ControllerBase
{
    private readonly ComplianceRuleService _service;

    public ComplianceRuleController(ComplianceRuleService service) => _service = service;

    /// <summary>Lists every rule with its effective settings.</summary>
    [HttpGet]
    public IReadOnlyList<RuleOverrideResponse> List() => _service.List();

    /// <summary>Saves one rule's override; audited as RULE_OVERRIDE.</summary>
    [HttpPut("{ruleId}")]
    public RuleOverrideResponse Update(string ruleId, [FromBody] UpdateRuleOverrideRequest body) =>
        _service.Update(ruleId, body);

    /// <summary>Adds an admin-defined rule (AD-18); returns 201. Audited as CUSTOM_RULE.</summary>
    [HttpPost("custom")]
    [ProducesResponseType(201)]
    public IActionResult CreateCustom([FromBody] CustomRuleRequest body) =>
        StatusCode(201, _service.CreateCustom(body));

    /// <summary>Replaces an admin-defined rule.</summary>
    [HttpPut("custom/{id}")]
    public RuleOverrideResponse UpdateCustom(long id, [FromBody] CustomRuleRequest body) =>
        _service.UpdateCustom(id, body);

    /// <summary>Deletes an admin-defined rule; returns 204. Built-in rules can only be disabled.</summary>
    [HttpDelete("custom/{id}")]
    public IActionResult DeleteCustom(long id)
    {
        _service.DeleteCustom(id);
        return NoContent();
    }
}
