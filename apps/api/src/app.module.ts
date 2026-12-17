import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContentController } from './content/content.controller';
import { ContentService } from './content/content.service';
import { dataSourceOptions } from './data-source';
import { ENTITIES } from './entities';
import { AdventuresController } from './game/adventures.controller';
import { AdventuresService } from './game/adventures.service';
import { Broadcaster } from './game/broadcaster.service';
import { CampaignsController } from './game/campaigns.controller';
import { CampaignsService } from './game/campaigns.service';
import { CreatorService } from './game/creator.service';
import { GameGateway } from './game/game.gateway';
import { NarratorService } from './game/narrator.service';
import { SessionService } from './game/session.service';
import { TurnService } from './game/turn.service';
import { MechanicsService } from './game/mechanics.service';
import { ProgressService } from './game/progress.service';
import { ChronicleService } from './game/chronicle.service';
import { CrosstalkService } from './game/crosstalk.service';
import { VoicesController } from './game/voices.controller';
import { HealthController } from './health.controller';
import { ImagesService } from './images/images.service';
import { ExtrasService } from './game/extras.service';
import { BioService } from './game/bio.service';
import { LooksService } from './game/looks.service';
import { PortraitJobs, SceneJobs } from './game/painting-jobs';
import { HeroVoiceService } from './game/hero-voice.service';
import { SceneArtService } from './game/scene-art.service';
import { ItemArtService } from './game/item-art.service';
import { WikiService } from './game/wiki.service';
import { PlaceLoreService } from './game/place-lore.service';
import { WikiController } from './game/wiki.controller';
import { GpuGate } from './llm/gpu-gate';
import { OllamaService } from './llm/ollama.service';
import { MediaService } from './media/media.service';
import { VoiceClient } from './voice/voice.client';

@Module({
  imports: [TypeOrmModule.forRoot(dataSourceOptions), TypeOrmModule.forFeature(ENTITIES)],
  controllers: [ContentController, CampaignsController, VoicesController, WikiController, HealthController, AdventuresController],
  providers: [ContentService, GpuGate, OllamaService, VoiceClient, MediaService, ImagesService, Broadcaster, SessionService, NarratorService, CreatorService, MechanicsService, ProgressService, SceneArtService,
    ExtrasService,
    BioService,
    PortraitJobs,
    SceneJobs,
    LooksService,
    HeroVoiceService, ItemArtService, PlaceLoreService, WikiService, ChronicleService, CrosstalkService, TurnService, CampaignsService, GameGateway, AdventuresService],
})
export class AppModule {}
