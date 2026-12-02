using DealerOps.Core.Community.Dto;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DealerOps.Core.Community;

/// <summary>Dealer community endpoints (COMM-01–COMM-11) for bound dealer users and the platform admin.</summary>
[ApiController]
[Route("api/v1/community")]
[Authorize]
public class CommunityController : ControllerBase
{
    private readonly CommunityService _communityService;

    public CommunityController(CommunityService communityService)
    {
        _communityService = communityService;
    }

    /// <summary>Lists the channels ordered by id.</summary>
    [HttpGet("channels")]
    public List<ChannelResponse> Channels() => _communityService.Channels();

    /// <summary>Creates a channel (platform admin only) and returns 201 with it.</summary>
    [HttpPost("channels")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    public IActionResult CreateChannel([FromBody] CreateChannelRequest body) =>
        StatusCode(201, _communityService.CreateChannel(body));

    /// <summary>
    /// Lists a channel's messages ascending by id: the latest 100, or the next 100 after
    /// <paramref name="afterId"/>; only those under <paramref name="topic"/> when it is given.
    /// </summary>
    [HttpGet("channels/{id}/messages")]
    public List<MessageResponse> Messages(long id, [FromQuery] long? afterId = null, [FromQuery] string? topic = null) =>
        _communityService.Messages(id, afterId, topic);

    /// <summary>Posts a message (dealership members only) and returns 201 with it.</summary>
    [HttpPost("channels/{id}/messages")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    public async Task<IActionResult> PostMessage(long id, [FromBody] PostMessageRequest body) =>
        StatusCode(201, await _communityService.PostMessage(id, body));

    /// <summary>Deletes a message as its author or the platform admin and returns 204.</summary>
    [HttpDelete("messages/{id}")]
    public IActionResult DeleteMessage(long id)
    {
        _communityService.DeleteMessage(id);
        return NoContent();
    }
}
