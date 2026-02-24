use anchor_lang::prelude::*;
use anchor_spl::token::{Burn, Mint, MintTo, Token, TokenAccount};

// NEW program ID — will be replaced after keygen
declare_id!("5cdbgBo3B9PBG76Pc3GqhcPe5CtSxWfLrH2DobpgydcY");

/// Base AGI burn for Wave 1 (100 AGI = 100 * 10^9 lamports)
const BASE_BURN: u64 = 100_000_000_000;
/// Base X1X mint for Wave 1 (1000 X1X = 1000 * 10^9 lamports)
const BASE_MINT: u64 = 1_000_000_000_000;

/// Cooldown slots before a new session can start (~30 seconds)
const SESSION_COOLDOWN_SLOTS: u64 = 75;

#[program]
pub mod x1_runner {
    use super::*;

    /// Initialize the global game state (called once by deployer)
    pub fn initialize(
        ctx: Context<Initialize>,
        max_supply: u64,
    ) -> Result<()> {
        let state = &mut ctx.accounts.state;
        state.authority = ctx.accounts.authority.key();
        state.agi_mint = ctx.accounts.agi_mint.key();
        state.x1x_mint = ctx.accounts.x1x_mint.key();
        state.max_supply = max_supply;
        state.total_burned = 0;
        state.total_minted = 0;
        state.total_waves = 0;
        state.bump = ctx.bumps.state;
        Ok(())
    }

    /// Start a new game session (must be called before playing)
    pub fn start_session(ctx: Context<StartSession>) -> Result<()> {
        let session = &mut ctx.accounts.session;
        let clock = Clock::get()?;
        
        // Enforce cooldown if session was recently claimed
        if session.start_slot > 0 && session.claimed {
            let slots_since_claim = clock.slot.saturating_sub(session.last_claim_slot);
            require!(
                slots_since_claim >= SESSION_COOLDOWN_SLOTS,
                RunnerError::SessionCooldown
            );
        }
        
        session.player = ctx.accounts.player.key();
        session.start_slot = clock.slot;
        session.claimed = false;
        session.wave = 0;
        session.bump = ctx.bumps.session;
        
        Ok(())
    }

    /// Claim rewards for completing a wave
    /// wave: the wave number completed (1, 2, 3, ...)
    /// Wave 1: burn 100 AGI, mint 1000 X1X
    /// Wave N: burn N*100 AGI, mint N*1000 X1X
    pub fn claim(ctx: Context<Claim>, wave: u64) -> Result<()> {
        require!(wave > 0 && wave <= 100, RunnerError::InvalidWave);
        
        let clock = Clock::get()?;
        
        // Session validation
        let session = &ctx.accounts.session;
        require!(session.start_slot > 0, RunnerError::NoActiveSession);
        require!(!session.claimed, RunnerError::SessionAlreadyClaimed);
        
        // Minimal time check: at least 20 seconds of play (50 slots)
        let elapsed_slots = clock.slot.saturating_sub(session.start_slot);
        require!(elapsed_slots >= 50, RunnerError::InsufficientPlayTime);

        // Calculate burn and mint amounts for this wave
        let burn_amount = BASE_BURN
            .checked_mul(wave)
            .ok_or(RunnerError::MathOverflow)?;
        let mint_amount = BASE_MINT
            .checked_mul(wave)
            .ok_or(RunnerError::MathOverflow)?;

        // Read state
        let state = &ctx.accounts.state;
        let max_supply = state.max_supply;
        let state_bump = state.bump;
        let agi_mint_key = state.agi_mint;
        let x1x_mint_key = state.x1x_mint;

        // Burn AGI from player
        let burn_ctx = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Burn {
                mint: ctx.accounts.agi_mint.to_account_info(),
                from: ctx.accounts.agi_from.to_account_info(),
                authority: ctx.accounts.player.to_account_info(),
            },
        );
        anchor_spl::token::burn(burn_ctx, burn_amount)?;

        // Enforce max supply before mint
        let current_supply = ctx.accounts.x1x_mint.supply;
        let new_supply = current_supply
            .checked_add(mint_amount)
            .ok_or(RunnerError::MathOverflow)?;
        require!(new_supply <= max_supply, RunnerError::MaxSupplyExceeded);

        // Mint X1X to player (mint authority = state PDA)
        let seeds = &[b"state", agi_mint_key.as_ref(), x1x_mint_key.as_ref(), &[state_bump]];
        let signer = &[&seeds[..]];
        let mint_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            MintTo {
                mint: ctx.accounts.x1x_mint.to_account_info(),
                to: ctx.accounts.x1x_to.to_account_info(),
                authority: ctx.accounts.state.to_account_info(),
            },
            signer,
        );
        anchor_spl::token::mint_to(mint_ctx, mint_amount)?;

        // Update session state
        let session = &mut ctx.accounts.session;
        session.claimed = true;
        session.wave = wave;
        session.last_claim_slot = clock.slot;
        
        // Update global stats
        let state = &mut ctx.accounts.state;
        state.total_burned = state.total_burned.saturating_add(burn_amount);
        state.total_minted = state.total_minted.saturating_add(mint_amount);
        state.total_waves = state.total_waves.saturating_add(1);

        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + GameState::SIZE,
        seeds = [b"state", agi_mint.key().as_ref(), x1x_mint.key().as_ref()],
        bump
    )]
    pub state: Account<'info, GameState>,

    #[account(mut)]
    pub authority: Signer<'info>,

    pub agi_mint: Account<'info, Mint>,
    #[account(mut)]
    pub x1x_mint: Account<'info, Mint>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct StartSession<'info> {
    #[account(
        seeds = [b"state", state.agi_mint.as_ref(), state.x1x_mint.as_ref()],
        bump = state.bump
    )]
    pub state: Account<'info, GameState>,

    #[account(
        init_if_needed,
        payer = player,
        space = 8 + PlayerSession::SIZE,
        seeds = [b"session", state.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub session: Account<'info, PlayerSession>,

    #[account(mut)]
    pub player: Signer<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(
        mut,
        seeds = [b"state", agi_mint.key().as_ref(), x1x_mint.key().as_ref()],
        bump = state.bump
    )]
    pub state: Account<'info, GameState>,

    #[account(
        mut,
        seeds = [b"session", state.key().as_ref(), player.key().as_ref()],
        bump = session.bump,
        constraint = session.player == player.key() @ RunnerError::InvalidSession
    )]
    pub session: Account<'info, PlayerSession>,

    #[account(mut)]
    pub player: Signer<'info>,

    #[account(mut, constraint = agi_mint.key() == state.agi_mint)]
    pub agi_mint: Account<'info, Mint>,
    #[account(
        mut,
        constraint = agi_from.owner == player.key(),
        constraint = agi_from.mint == agi_mint.key()
    )]
    pub agi_from: Account<'info, TokenAccount>,

    #[account(mut, constraint = x1x_mint.key() == state.x1x_mint)]
    pub x1x_mint: Account<'info, Mint>,
    #[account(
        mut,
        constraint = x1x_to.owner == player.key(),
        constraint = x1x_to.mint == x1x_mint.key(),
    )]
    pub x1x_to: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(Default)]
pub struct GameState {
    pub authority: Pubkey,
    pub agi_mint: Pubkey,
    pub x1x_mint: Pubkey,
    pub max_supply: u64,
    pub total_burned: u64,
    pub total_minted: u64,
    pub total_waves: u64,
    pub bump: u8,
}

impl GameState {
    // 32*3 + 8*4 + 1 = 96 + 32 + 1 = 129
    pub const SIZE: usize = 32 + 32 + 32 + 8 + 8 + 8 + 8 + 1;
}

#[account]
#[derive(Default)]
pub struct PlayerSession {
    pub player: Pubkey,
    pub start_slot: u64,
    pub last_claim_slot: u64,
    pub wave: u64,
    pub claimed: bool,
    pub bump: u8,
}

impl PlayerSession {
    // 32 + 8 + 8 + 8 + 1 + 1 = 58
    pub const SIZE: usize = 32 + 8 + 8 + 8 + 1 + 1;
}

#[error_code]
pub enum RunnerError {
    #[msg("Invalid wave number")]
    InvalidWave,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Max supply exceeded")]
    MaxSupplyExceeded,
    #[msg("No active session - call start_session first")]
    NoActiveSession,
    #[msg("Session already claimed - start a new session")]
    SessionAlreadyClaimed,
    #[msg("Invalid session")]
    InvalidSession,
    #[msg("Not enough play time")]
    InsufficientPlayTime,
    #[msg("Session cooldown active - wait before starting new session")]
    SessionCooldown,
}
