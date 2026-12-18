"""SQLAlchemy 모델 패키지. lifespan 에서 import 되어 Base.metadata 에 등록됨."""
from src.models.ad_session import AdMessage, AdSession, MessageRole
from src.models.admin import Admin
from src.models.advertiser_brand import AdvertiserBrand
from src.models.advertiser_collab_request import AdvertiserCollabRequest, AdvertiserCollabRequestRound
from src.models.admin_permission import AdminPermission
from src.models.admin_refresh_token import AdminRefreshToken
from src.models.faq import Faq
from src.models.media import KeywordCategory, MediaItem, MediaKeyword
from src.models.media_image import MediaImage
from src.models.media_favorite import MediaFavorite
from src.models.collab_store_pin import CollabStorePin
from src.models.media_master import Media
from src.models.media_plan import MediaPlan
from src.models.inquiry import Inquiry
from src.models.member_profile import BusinessRegistration, BusinessRegistrationRejection, MemberSanction
from src.models.proposal import Proposal
from src.models.proposal_counter_file import ProposalCounterFile
from src.models.proposal_item import ProposalItem
from src.models.user import MemberWithdrawal, PasswordReset, RefreshToken, SocialAccount, User
from src.models.user_login_log import UserLoginLog
from src.models.ai_recommend_job import AiRecommendJob
from src.models.partners_store import PartnersStore, PartnersStoreRequest, PartnersStoreType
from src.models.collab import (
    Collab,
    CollabNotice,
    CollabParticipant,
    CollabPhoto,
    CollabReportFile,
    CollabStoreChange,
)
from src.models.collab_contract import (
    CollabContract,
    CollabDeal,
    CollabEvent,
    CollabProductionItem,
    CollabProductionPhoto,
)
from src.models.collab_lead import CollabLead, CollabLeadSetting
from src.models.collab_request_setting import CollabRequestSetting
from src.models.signed_document import SignedDocument, SignedDocumentSigner
from src.models.kakao_template import KakaoSetting, KakaoTemplate
from src.models.mail_template import MailTemplate

__all__ = [
    "AdMessage",
    "AdvertiserBrand",
    "AdvertiserCollabRequest",
    "AdvertiserCollabRequestRound",
    "AiRecommendJob",
    "PartnersStore",
    "PartnersStoreRequest",
    "PartnersStoreType",
    "Collab",
    "CollabNotice",
    "CollabParticipant",
    "CollabPhoto",
    "CollabReportFile",
    "CollabStoreChange",
    "CollabContract",
    "CollabDeal",
    "CollabEvent",
    "CollabProductionItem",
    "CollabProductionPhoto",
    "CollabLead",
    "CollabLeadSetting",
    "CollabRequestSetting",
    "SignedDocument",
    "SignedDocumentSigner",
    "AdSession",
    "MessageRole",
    "KeywordCategory",
    "MediaItem",
    "MediaKeyword",
    "Media",
    "MediaFavorite",
    "CollabStorePin",
    "MediaImage",
    "MediaPlan",
    "Faq",
    "Admin",
    "AdminPermission",
    "AdminRefreshToken",
    "User",
    "RefreshToken",
    "UserLoginLog",
    "SocialAccount",
    "MemberWithdrawal",
    "PasswordReset",
    "BusinessRegistration",
    "MemberSanction",
    "BusinessRegistrationRejection",
    "Proposal",
    "ProposalCounterFile",
    "ProposalItem",
    "Inquiry",
]
