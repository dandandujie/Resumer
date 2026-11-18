import { toast } from "../ui/Toast";

/** 入口已就位、功能尚未移植到 nsh 版本时的明确告知；移植完成后删除对应调用。 */
export const pendingFeature = (name: string) => toast.info(`“${name}”尚未移植到 nsh 版本。`);
