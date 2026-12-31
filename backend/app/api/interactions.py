"""User interaction tracking endpoints."""

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import User, require_write_access
from app.core.database import get_db
from app.models.user_interaction import UserInteraction

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/interactions", tags=["interactions"])


class InteractionCreate(BaseModel):
    """Schema for creating user interaction.

    ``user_id`` is read only from a service caller. For everybody else the
    person's number comes from the verified token and this field is ignored.
    """
    user_id: str | None = None
    card_id: str
    action: str  # view, read, skip, save
    dwell_time: int | None = None


@router.post("/track")
async def track_interaction(
    interaction: InteractionCreate,
    db: AsyncSession = Depends(get_db),
    caller: User = Depends(require_write_access),
) -> dict:
    """
    Track a user interaction with a card.

    The person's number comes from the verified token. Only the service role,
    which has no person behind it, names the user in the body.

    Args:
        interaction: Interaction data
        db: Database session

    Returns:
        Confirmation message
    """
    if "service" in caller.roles:
        if interaction.user_id is None:
            raise HTTPException(status_code=422, detail="user_id is required for service callers")
        user_id = interaction.user_id
    else:
        user_id = caller.id

    user_interaction = UserInteraction(
        user_id=user_id,
        card_id=interaction.card_id,
        action=interaction.action,
        dwell_time=interaction.dwell_time,
    )

    db.add(user_interaction)
    await db.commit()

    return {"message": "Interaction tracked", "id": str(user_interaction.id)}


@router.get("/recent/{user_id}")
async def get_recent_interactions(
    user_id: str,
    limit: int = 5,
    db: AsyncSession = Depends(get_db),
    caller: User = Depends(require_write_access),
) -> dict:
    """
    Get user's recent interactions for context building.

    Reading history is private: callers may only query their own history
    unless they hold the service role.

    Args:
        user_id: User identifier
        limit: Number of recent interactions (default: 5)
        db: Database session

    Returns:
        List of recent card IDs
    """
    if caller.id != user_id and "service" not in caller.roles:
        raise HTTPException(status_code=403, detail="Cannot read another user's history")

    stmt = (
        select(UserInteraction.card_id)
        .where(
            and_(
                UserInteraction.user_id == user_id,
                UserInteraction.action.in_(["view", "read"]),  # Only meaningful interactions
            )
        )
        .order_by(UserInteraction.created_at.desc())
        .limit(limit)
    )

    result = await db.execute(stmt)
    card_ids = [str(row[0]) for row in result.fetchall()]

    return {
        "user_id": user_id,
        "recent_card_ids": card_ids,
        "count": len(card_ids),
    }
