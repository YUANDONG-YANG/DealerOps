using DealerOps.AiService.Adapter;
using DealerOps.AiService.Dto;
using DealerOps.AiService.Support;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.AiService.Controller;

/// <summary>Internal community-check endpoint called by Core through the Gateway.</summary>
[ApiController]
[Route("internal/v1")]
public class CommunityCheckController : ControllerBase
{
    private readonly CommunityCheckAdapter _adapter;

    /// <summary>Creates the community-check controller.</summary>
    /// <param name="adapter">Adapter that calls the model and parses its verdict.</param>
    public CommunityCheckController(CommunityCheckAdapter adapter)
    {
        _adapter = adapter;
    }

    /// <summary>Returns whether one community message keeps the community rules.</summary>
    /// <param name="body">The message about to be posted.</param>
    /// <returns>A successful body with the verdict.</returns>
    /// <exception cref="ModelFailureException">The model call failed or returned no usable verdict.</exception>
    [HttpPost("community-check")]
    public async Task<CommunityCheckOkResponse> CommunityCheck([FromBody] CommunityCheckInternalRequest body)
    {
        return await _adapter.RunAsync(body);
    }
}
